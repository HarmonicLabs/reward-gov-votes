import { Address, NetworkT } from "@harmoniclabs/buildooor";
import { readFile } from "fs/promises";

export interface User {
    address: Address,
    sk: Uint8Array,
    pk: Uint8Array,
    pkh: Uint8Array,
}

export async function readUser( network: NetworkT, path: string = "./secrets/" ): Promise<User>
{
    if( !path.endsWith("/") ) path += "/";
    const [
        addrStr,
        sk,
        pk,
        pkh
    ] = await Promise.all([
        readFile( path+network+"-address.addr", "utf-8"),
        readFile( path + "wallet.sk"),
        readFile( path + "wallet.pk"),
        readFile( path + "wallet.pkh")
    ]);

    return {
        address: Address.fromString( addrStr ),
        sk,
        pk,
        pkh
    };
}