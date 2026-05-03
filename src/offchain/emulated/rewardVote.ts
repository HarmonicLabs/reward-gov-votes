import { DataConstr, defaultProtocolParameters, TxBuilder, UTxO, Value, Vote, Voter, VoterKind, VotingProcedure } from "@harmoniclabs/buildooor";
import { readUser } from "../readUser";
import { StupidEmulator } from "../StupidEmulator";
import { GOV_ACTION_ID } from "../constants";
import { getDefaultAppliedValidator } from "../getAppliedValidator";

void async function main()
{
    const network: "testnet" | "mainnet" = "mainnet" as any;
    const user = await readUser( network );
    const emulator = new StupidEmulator();
    const applied = await getDefaultAppliedValidator();

    const userVoter = new Voter({
        kind: VoterKind.DRepKeyHash,
        hash: user.address.paymentCreds.hash
    });

    emulator.addUtxos([
        ...new Array( 10 ).fill(0).map( (_, i) =>
            new UTxO({
                utxoRef: {
                    id: "a".repeat(64),
                    index: i
                },
                resolved: {
                    address: user.address,
                    value: Value.lovelaces( 100_000_000 )
                }
            })
        ),
        new UTxO({
            utxoRef: {
                id: "b".repeat(64),
                index: 0
            },
            resolved: {
                address: applied.address,
                value: Value.lovelaces( 100_000_000 ),
                datum: userVoter.toData()
            }
        })
    ]);

    const scriptUtxos = await emulator.addressUtxos( applied.address );
    const scriptInput = scriptUtxos[0];

    const userUtxos = await emulator.addressUtxos( user.address );
    const userInput = userUtxos[0];

    const txBuilder = new TxBuilder( defaultProtocolParameters );
    const tx = await txBuilder.build({
        inputs: [
            { utxo: userInput },
            {
                utxo: scriptInput,
                inputScript: {
                    script: applied.script,
                    redeemer: new DataConstr( 0, [] )
                }
            }
        ],
        votingProcedures: [
            {
                voter: userVoter,
                votes: [{
                    govActionId: GOV_ACTION_ID,
                    vote: {
                        vote: Vote.Yes,
                    }
                }]
            }
        ],
        changeAddress: user.address
    });

    console.log(
        JSON.stringify( tx, null, 2 )
    );
}()