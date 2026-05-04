import "dotenv/config";
import { readUser } from "./readUser";
import { getAppliedValidator } from "./getAppliedValidator";
import {
    Address,
    DataConstr,
    defaultMainnetGenesisInfos,
    Tx,
    TxBuilder,
    TxWitnessSet,
    UTxO,
    Value,
} from "@harmoniclabs/buildooor";
import { BlockfrostPluts } from "@harmoniclabs/blockfrost-pluts";
import { EXPIRATION_POSIX, GOV_ACTION_ID, OWNER_PKH } from "./constants";

// ─── Config ───────────────────────────────────────────────
const BATCH_SIZE = 100; // script inputs per recovery tx
const FEE_UTXO_LOVELACES = 2_000_000n; // ADA per fee UTxO when splitting
// ──────────────────────────────────────────────────────────

const projectId = process.env.BLOCKFROST_PROJECT_ID_MAINNET;
if (!projectId) throw new Error("BLOCKFROST_PROJECT_ID_MAINNET is not set");

const RECOVER_REDEEMER = new DataConstr(1, []);

void async function main() {
    const user = await readUser("mainnet");
    const applied = await getAppliedValidator(
        GOV_ACTION_ID,
        EXPIRATION_POSIX,
        OWNER_PKH,
        "mainnet"
    );

    const blockfrost = new BlockfrostPluts({ projectId });
    const pp = await blockfrost.getProtocolParameters();

    const ownerAddr = Address.fromString("addr1q9lsurm0hq9mltdxu7y8d67lz5dc0kfkxr7cgn8t6nnyrhn228prjx9u5vdp94cfj4v7a0dsc272ltr7m5mxegltjqasw42p4h");

    const scriptUtxos = await blockfrost.addressUtxos(applied.address);
    if (scriptUtxos.length === 0) {
        console.log("Nothing to recover at", applied.address.toString());
        return;
    }

    const refUtxo = scriptUtxos.find(u => u.resolved.refScript !== undefined);
    if (!refUtxo) throw new Error("Reference script UTxO not found at script address");

    const recoverableUtxos = scriptUtxos.filter(u => u.resolved.refScript === undefined);
    console.log(
        `Found ${scriptUtxos.length} script UTxOs (${recoverableUtxos.length} datum'd + 1 ref script)`
    );

    let userUtxos = await blockfrost.addressUtxos(user.address);
    const txBuilder = new TxBuilder(pp, defaultMainnetGenesisInfos);

    const invalidBefore = txBuilder.posixToSlot(Date.now()) - 10000;

    const totalBatches = Math.ceil(recoverableUtxos.length / BATCH_SIZE);
    // One fee input per batch + one collateral (also used as the ref-script tx input).
    const neededFeeUtxos = totalBatches + 1;

    if (userUtxos.length < neededFeeUtxos - 1) {
        const missing = neededFeeUtxos - userUtxos.length;

        if (userUtxos.length === 0) throw new Error(
            `User has no UTxOs to pay fees with, need to split at least ${missing} new UTxOs; ` +
            `fund: ${user.address.toString()}`
        );

        console.log(
            `Only ${userUtxos.length} user UTxOs available, need ${neededFeeUtxos}. Splitting ${missing} new UTxOs...`
        );

        const splitTx = txBuilder.buildSync({
            inputs: userUtxos.map(utxo => ({ utxo })),
            outputs: Array.from({ length: missing - 1 }, () => ({
                address: user.address,
                value: Value.lovelaces(FEE_UTXO_LOVELACES),
            })),
            changeAddress: user.address,
        });
        splitTx.signWith(user.sk);

        const splitHash = await blockfrost.submitTx(splitTx);
        console.log(`Split tx submitted: ${splitHash}`);
        console.log("Waiting for split tx to propagate...");
        await new Promise(r => setTimeout(r, 30_000));

        userUtxos = await blockfrost.addressUtxos(user.address);
        if (userUtxos.length < neededFeeUtxos) {
            throw new Error(
                `Split did not propagate yet: have ${userUtxos.length}, need ${neededFeeUtxos}`
            );
        }
    }

    // Reserve the largest ADA-only UTxO as collateral; reused on every batch
    // since collateral inputs aren't consumed when the script succeeds.
    const collateralUtxo = pickCollateral(userUtxos);
    console.log(
        `Using collateral: ${collateralUtxo.utxoRef.id.toString()}#${collateralUtxo.utxoRef.index} ` +
        `(${Number(collateralUtxo.resolved.value.lovelaces) / 1e6} ADA)`
    );
    userUtxos = userUtxos.filter(u =>
        u.utxoRef.id.toString() !== collateralUtxo.utxoRef.id.toString()
        || u.utxoRef.index !== collateralUtxo.utxoRef.index
    );

    for (let b = 0; b < totalBatches; b++) {
        const batch = recoverableUtxos.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE);
        const batchValue = batch.reduce((sum, u) => sum + u.resolved.value.lovelaces, 0n);

        console.log(
            `\nBatch ${b + 1}/${totalBatches}: ${batch.length} inputs, ${Number(batchValue) / 1e6} ADA`
        );

        const feeInput = pickFeeInput(userUtxos);
        const tx = txBuilder.buildSync({
            inputs: [
                { utxo: feeInput },
                ...batch.map(utxo => ({
                    utxo,
                    referenceScript: {
                        refUtxo,
                        datum: "inline" as const,
                        redeemer: RECOVER_REDEEMER,
                    },
                })),
            ],
            collaterals: [collateralUtxo],
            invalidBefore,
            changeAddress: ownerAddr,
        });
        tx.signWith(user.sk);

        console.log(`Batch ${b + 1} tx: ${JSON.stringify(tx.toJson(), null, 2)}`);
        const txHash = await blockfrost.submitTx(tx);
        console.log(`Batch ${b + 1} submitted: ${txHash}`);

        userUtxos = userUtxos.filter(u =>
            u.utxoRef.id.toString() !== feeInput.utxoRef.id.toString()
            || u.utxoRef.index !== feeInput.utxoRef.index
        );

        if (b < totalBatches - 1) {
            console.log("Waiting for tx to propagate...");
            await new Promise(r => setTimeout(r, 20_000));
        }
    }

    // Recover the reference script UTxO itself (script attached inline).
    console.log("\nRecovering reference script UTxO...");
    if (totalBatches > 0) await new Promise(r => setTimeout(r, 20_000));

    console.log(
        ownerAddr.paymentCreds.hash.toString()
    );

    console.log( refUtxo.resolved.address.paymentCreds.hash.toString() );
    console.log( refUtxo.resolved.refScript!.hash.toString() );

    // Last tx: reuse the collateral UTxO as the regular input.
    // The refUtxo we're spending already has the script attached as `refScript`,
    // which the ledger uses to satisfy `scriptsNeeded` implicitly. Two failure
    // modes to avoid:
    //   - `referenceScript` mode → buildooor adds refUtxo to refInputs, but
    //     Conway requires `inputs ∩ refInputs = ∅` → BabbageNonDisjointRefInputs.
    //   - `inputScript` mode → buildooor pushes the script into the witness
    //     set, duplicating the refScript on the input → ExtraneousScriptWitnesses.
    // Workaround: build with `inputScript` (so the redeemer + scriptDataHash
    // are wired up), then strip the duplicate script from the witness set.
    // The signature is over the tx body hash (which excludes witness scripts),
    // so signing after the strip still produces a valid tx.
    const tx = txBuilder.buildSync({
        inputs: [
            { utxo: collateralUtxo },
            {
                utxo: refUtxo,
                inputScript: {
                    script: refUtxo.resolved.refScript!,
                    datum: "inline" as const,
                    redeemer: RECOVER_REDEEMER,
                },
            },
        ],
        fee: 220_000n,
        collaterals: [collateralUtxo],
        invalidBefore,
        changeAddress: ownerAddr,
    });

    tx.signWith(user.sk);

    // TxWitnessSet's properties are defined with no-op setters, so we can't
    // mutate `plutusV3Scripts` in place. Build a new Tx with a fresh witness
    // set that omits the script — the body hash is unchanged, so the vkey
    // signature from `tx` remains valid for the new tx.
    const finalTx = new Tx({
        body: tx.body,
        witnesses: new TxWitnessSet({
            vkeyWitnesses: tx.witnesses.vkeyWitnesses,
            redeemers: tx.witnesses.redeemers,
        }),
        isScriptValid: tx.isScriptValid,
        auxiliaryData: tx.auxiliaryData,
    });

    console.log(`Ref-script tx: ${JSON.stringify(finalTx.toJson(), null, 2)}`);
    const txHash = await blockfrost.submitTx(finalTx);
    console.log(`Reference script UTxO recovered: ${txHash}`);

    console.log("\nDone!");
}();

function pickCollateral(utxos: UTxO[]): UTxO {
    const sorted = [...utxos]
        .filter(u => Value.isAdaOnly(u.resolved.value))
        .sort((a, b) => Number(b.resolved.value.lovelaces - a.resolved.value.lovelaces));
    const picked = sorted[0];
    if (!picked) throw new Error("No ADA-only user UTxO available for collateral");
    return picked;
}

function pickFeeInput(utxos: UTxO[]): UTxO {
    const sorted = [...utxos].sort(
        (a, b) => Number(b.resolved.value.lovelaces - a.resolved.value.lovelaces)
    );
    const adaOnly = sorted.find(u => Value.isAdaOnly(u.resolved.value));
    const picked = adaOnly ?? sorted[0];
    if (!picked) throw new Error("No user UTxO available to pay fees");
    return picked;
}
