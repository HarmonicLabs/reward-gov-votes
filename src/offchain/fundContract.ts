import "dotenv/config";
import { readUser } from "./readUser";
import { getAppliedValidator } from "./getAppliedValidator";
import {
    defaultMainnetGenesisInfos,
    TxBuilder,
    Value,
    Voter,
    VoterKind,
    dataFromCbor,
    UTxO,
} from "@harmoniclabs/buildooor";
import { BlockfrostPluts } from "@harmoniclabs/blockfrost-pluts";
import { EXPIRATION_POSIX, GOV_ACTION_ID, OWNER_PKH } from "./constants";
import { readFileSync, write } from "node:fs";
import { writeFile } from "node:fs/promises";

// ─── Config ───────────────────────────────────────────────
const BATCH_SIZE = 100; // outputs per transaction
// ──────────────────────────────────────────────────────────

const projectId = process.env.BLOCKFROST_PROJECT_ID_MAINNET;
if (!projectId) throw new Error("BLOCKFROST_PROJECT_ID_MAINNET is not set");

interface DrepEntry {
    rank: number;
    drep_id: string;
    credentialsCbor: string;
    stakeLovelace: number;
    bonusLovelace: number;
    totalLovelace: number;
}

interface CalcResult {
    config: unknown;
    summary: unknown;
    dreps: DrepEntry[];
}

function voterFromCbor(cbor: string): Voter {
    // cbor is "80581c<hex>" (key hash) or "81581c<hex>" (script hash)
    const tag = cbor.slice(0, 2);
    const hash = cbor.slice(6); // skip tag + 581c
    const kind = tag === "81" ? VoterKind.DRepScript : VoterKind.DRepKeyHash;
    return new Voter({ kind, hash });
}

void async function main() {
    const calcResult: CalcResult = JSON.parse(
        readFileSync(new URL("../../reward-calc-result.json", import.meta.url), "utf-8")
    );
    const allDreps = calcResult.dreps;

    console.log(`Funding ${allDreps.length} DReps in batches of ${BATCH_SIZE}`);

    const user = await readUser("mainnet");
    const applied = await getAppliedValidator(
        GOV_ACTION_ID,
        EXPIRATION_POSIX,
        OWNER_PKH,
        "mainnet"
    );

    // write to file the fully applied script for reference
    await writeFile(
        `./applied-validator-${GOV_ACTION_ID.id}-${GOV_ACTION_ID.index}.cbor`,
        applied.script.toCbor(),
    );

    const blockfrost = new BlockfrostPluts({
        projectId,
    });

    const pp = await blockfrost.getProtocolParameters();

    let availableUtxos = await blockfrost.addressUtxos(user.address);

    const totalBatches = Math.ceil(allDreps.length / BATCH_SIZE);

    for (let b = 0; b < totalBatches; b++) {
        const batch = allDreps.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE);
        const batchTotal = batch.reduce((sum, d) => sum + BigInt(d.totalLovelace), 0n);

        console.log(`\nBatch ${b + 1}/${totalBatches}: ${batch.length} outputs, ${Number(batchTotal) / 1e6} ADA`);

        // Pick an input with enough ADA (batch total + fees + change min utxo)
        const needed = batchTotal + 3_000_000n; // +3 extra for fees
        const sortedUtxos = [...availableUtxos].sort(
            (a, b_) => Number(b_.resolved.value.lovelaces - a.resolved.value.lovelaces)
        );

        // Greedily select inputs until we have enough
        const selectedInputs: UTxO[] = [];
        let selectedTotal = 0n;
        for (const u of sortedUtxos) {
            selectedInputs.push(u);
            selectedTotal += u.resolved.value.lovelaces;
            if (selectedTotal >= needed) break;
        }

        if (selectedTotal < needed) {
            console.error(`Not enough ADA. Have ${Number(selectedTotal) / 1e6}, need ${Number(needed) / 1e6}`);
            break;
        }

        const outputs = batch.map(d => ({
            address: applied.address,
            value: Value.lovelaces(BigInt(d.totalLovelace)),
            datum: voterFromCbor(d.credentialsCbor).toData(),
        }));

        const txBuilder = new TxBuilder(pp, defaultMainnetGenesisInfos);
        const tx = txBuilder.buildSync({
            inputs: selectedInputs.map(utxo => ({ utxo })),
            outputs,
            changeAddress: user.address,
        });
        tx.signWith(user.sk);

        console.log(`Submitting batch ${b + 1}...`);
        const txHash = await blockfrost.submitTx(tx);
        console.log(`Batch ${b + 1} submitted: ${txHash}`);

        // Wait for the change UTxO to appear before next batch
        if (b < totalBatches - 1) {
            console.log("Waiting for tx to propagate...");
            await new Promise(r => setTimeout(r, 20_000));
            // availableUtxos = await blockfrost.addressUtxos(user.address);
            availableUtxos = availableUtxos.filter(u => !selectedInputs.includes( u ));
            availableUtxos.push( new UTxO({
                utxoRef: {
                    id: txHash,
                    index: tx.body.outputs.length - 1
                },
                resolved: tx.body.outputs[ tx.body.outputs.length - 1 ]
            }) );
        }
    }

    console.log("\nDone!");
}();
