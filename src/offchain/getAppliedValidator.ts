import { Address, Application, compileUPLC, Credential, parseUPLC, Script, ScriptType, UPLCConst, UPLCProgram } from "@harmoniclabs/buildooor";
import { readFile } from "node:fs/promises";
import { readUser } from "./readUser";
import { GOV_ACTION_ID } from "./constants";


export async function getAppliedValidator(): Promise<{
    script: Script<ScriptType.PlutusV3>,
    address: Address
}>
{
    const bytes = await readFile("./out/out.flat");
    const program = parseUPLC( bytes );
    const version = program.version;
    const user = await readUser("testnet");
    let body = program.body;
    body = new Application(
        body,
        UPLCConst.data( GOV_ACTION_ID.toData() )
    );
    body = new Application(
        body,
        UPLCConst.int( 10 )
        // UPLCConst.int( Date.now() - 10_000 )
    );
    body = new Application(
        body,
        UPLCConst.byteString( user.pkh )
    );

    const appliedBytes = compileUPLC(
        new UPLCProgram(
            version,
            body
        )
    );

    const script = Script.plutusV3( appliedBytes );
    const address = Address.testnet( Credential.script( script.hash ) );
    return {
        script,
        address
    };
}