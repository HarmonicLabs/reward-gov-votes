import { readFile } from "fs/promises";
import { adaptProtocolParams } from "./adaptProtocolParams";
import { ProtocolParameters } from "@harmoniclabs/buildooor";

export async function readProtocolParams( mainnet: boolean ): Promise<ProtocolParameters>
{
    return adaptProtocolParams(
        JSON.parse(
            await readFile(
                mainnet ?
                "./blockfrost-like.protocolParams.mainnet.json" :
                "./blockfrost-like.protocolParams.preprod.json",
                "utf-8"
            )
        )
    )
}