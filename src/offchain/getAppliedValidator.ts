import { Address, Application, compileUPLC, Credential, fromHex, parseUPLC, Script, ScriptType, TxOutRef, UPLCConst, UPLCProgram } from "@harmoniclabs/buildooor";
import { readFile } from "node:fs/promises";
import { readUser } from "./readUser";
import { EXPIRATION_POSIX, GOV_ACTION_ID, OWNER_PKH } from "./constants";

export async function getAppliedValidator(
    govActionId: TxOutRef,
    expiry: bigint | number,
    ownerPkh: string | Uint8Array,
    network: "mainnet" | "testnet" = "mainnet"
): Promise<{
    script: Script<ScriptType.PlutusV3>,
    address: Address
}> {
    const bytes = await readFile("./out/out.flat");
    const program = parseUPLC( bytes );
    const version = program.version;
    const pkh = typeof ownerPkh === "string" ? fromHex( ownerPkh ) : ownerPkh;
    let body = program.body;
    body = new Application(
        body,
        UPLCConst.data( govActionId.toData() )
    );
    body = new Application(
        body,
        UPLCConst.int( expiry )
    );
    body = new Application(
        body,
        UPLCConst.byteString( pkh )
    );

    const appliedBytes = compileUPLC(
        new UPLCProgram(
            version,
            body
        )
    );

    const script = Script.plutusV3( appliedBytes );
    // const address = Address.testnet( Credential.script( script.hash ) );
    const address = new Address({
        network,
        paymentCreds: Credential.script( script.hash )
    });
    return {
        script,
        address
    };
}


export async function getDefaultAppliedValidator(): Promise<{
    script: Script<ScriptType.PlutusV3>,
    address: Address
}>
{
    return getAppliedValidator(
        GOV_ACTION_ID,
        EXPIRATION_POSIX,
        OWNER_PKH
    );
}