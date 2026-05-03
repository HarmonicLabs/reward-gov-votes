import { readUser } from "./readUser";
import { getAppliedValidator } from "./getAppliedValidator";
import { defaultMainnetGenesisInfos, TxBuilder, TxOutRef, Value, Voter, VoterKind } from "@harmoniclabs/buildooor";
import { BlockfrostPluts } from "@harmoniclabs/blockfrost-pluts";
import { EXPIRATION_POSIX, GOV_ACTION_ID, OWNER_PKH } from "./constants";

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
        customBackend: "https://blockfrost-mainnet.onchainapps.io/",
    });

    console.log("get user utxos...", user.address.toString());
    const userUtxos = await blockfrost.addressUtxos(
        user.address
    );

    const input = userUtxos.find(
        u => Value.isAdaOnly( u.resolved.value ) && u.resolved.value.lovelaces >= 15_000_000n
    ) ?? userUtxos.find(
        u => u.resolved.value.lovelaces >= 15_000_000n
    );
    if( !input ) throw new Error("User has no UTxOs");

    console.log("tx building...");
    const txBuilder = new TxBuilder(
        await blockfrost.getProtocolParameters(),
        defaultMainnetGenesisInfos
    );
    const tx = txBuilder.buildSync({
        inputs: [{ utxo: input }],
        outputs: [{
            address: applied.address,
            value: Value.lovelaces( 5_000_000n ),
            datum: new Voter({
                kind: VoterKind.DRepKeyHash,
                hash: "8f2b45094df19c26eeea7d19a7293c6203adc09ddc7bfa7a7db3f372"
            }).toData()
        }],
        changeAddress: user.address,
    });
    tx.signWith( user.sk );
    console.log(
        JSON.stringify( tx, undefined, 2 )
    );
    const txHash = await blockfrost.submitTx( tx );
    console.log("Submitted tx with hash", txHash);
}();