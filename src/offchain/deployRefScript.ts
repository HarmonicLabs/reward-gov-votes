import "dotenv/config";
import { readUser } from "./readUser";
import { getAppliedValidator } from "./getAppliedValidator";
import { defaultMainnetGenesisInfos, toHex, TxBuilder, TxOutRef, UTxO, Value, Voter, VoterKind } from "@harmoniclabs/buildooor";
import { BlockfrostPluts } from "@harmoniclabs/blockfrost-pluts";
import { EXPIRATION_POSIX, GOV_ACTION_ID, OWNER_PKH } from "./constants";
import { writeFile } from "node:fs/promises";

const projectId = process.env.BLOCKFROST_PROJECT_ID_MAINNET;
if (!projectId) throw new Error("BLOCKFROST_PROJECT_ID_MAINNET is not set");

void async function main() {
    console.log("Reading user...");
    const user = await readUser("mainnet");

    console.log("Getting applied validator...");
    const applied = await getAppliedValidator(
        // dingo gov action
        GOV_ACTION_ID,
        EXPIRATION_POSIX,
        OWNER_PKH,
        "mainnet"
    );
    const blockfrost = new BlockfrostPluts({
        projectId,
        // customBackend: "https://blockfrost-mainnet.onchainapps.io/",
    });

    // write to file the fully applied script for reference
    await writeFile(
        `./applied-validator-${GOV_ACTION_ID.id}-${GOV_ACTION_ID.index}.cbor`,
        applied.script.toCbor(),
    );

    console.log("get user utxos...", user.address.toString());
    const userUtxos = await blockfrost.addressUtxos(
        user.address
    );

    const input = userUtxos.find(
        u => Value.isAdaOnly( u.resolved.value ) && u.resolved.value.lovelaces >= 20_000_000n
    ) ?? userUtxos.find(
        u => u.resolved.value.lovelaces >= 20_000_000n
    );
    if( !input ) throw new Error("User has no UTxOs");

    console.log("tx building...");
    const txBuilder = new TxBuilder(
        await blockfrost.getProtocolParameters(),
        defaultMainnetGenesisInfos
    );
    const tx = txBuilder.buildSync({
        inputs: [{ utxo: input }],
        outputs: [txBuilder.minimizeLovelaces({
            address: applied.address,
            value: Value.lovelaces( 5_000_000n ),
            refScript: applied.script,
        }, 700_000n )],
        changeAddress: user.address,
    });
    tx.signWith( user.sk );
    console.log(
        JSON.stringify( tx, undefined, 2 )
    );
    const txHash = await blockfrost.submitTx( tx );
    console.log("Submitted tx with hash", txHash);

    console.log("deploy utxo cbor:", toHex( 
        new UTxO({
            utxoRef: {
                id: txHash,
                index: 0
            },
            resolved: tx.body.outputs[0]
        }).toCbor()
    ));
}();