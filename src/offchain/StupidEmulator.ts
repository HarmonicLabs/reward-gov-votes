import { Address, AddressStr, CanBeTxOutRef, defaultProtocolParameters, forceTxOutRefStr, ProtocolParameters, Tx, TxOutRefStr, UTxO } from "@harmoniclabs/cardano-ledger-ts";
import { toHex } from "@harmoniclabs/uint8array-utils";
import { AddrStrAndQuantity } from "@harmoniclabs/blockfrost-pluts";
import { CanBeCborString, Cbor, CborArray, CborMap, CborObj, CborString, CborText, CborUInt, defaultPreprodGenesisInfos, forceCborString, GenesisInfos } from "@harmoniclabs/buildooor";
import { Asset } from "./Asset";

export class StupidEmulator
{
    readonly utxos: Map<TxOutRefStr, UTxO>;
    readonly addrIdx: Map<AddressStr, Set<TxOutRefStr>>;
    readonly assetIdx: Map<string /* unit */, Map<AddressStr, bigint>>;

    constructor()
    {
        this.utxos = new Map();
        this.addrIdx = new Map();
        this.assetIdx = new Map();
    }

    async getGenesisInfos(): Promise<GenesisInfos>
    {
        return Promise.resolve( defaultPreprodGenesisInfos );
    }

    async getProtocolParameters(): Promise<ProtocolParameters>
    {
        return Promise.resolve( defaultProtocolParameters );
    }

    submitTx( _tx: Tx | string ): Promise<string | undefined>
    {
        return Promise.resolve( this.submitTxSync( _tx ) );
    }
    submitTxSync( _tx: Tx | string ): string | undefined
    {
        const tx = _tx instanceof Tx ? _tx : Tx.fromCbor( _tx );
        if(
            !this.removeUtxos(
                tx.body.inputs
                .map( i => i.utxoRef.toString() )
            )
        ) return undefined;
        
        const txHash = tx.hash.toString();
        this.addUtxos(
            tx.body.outputs.map(( o, i ) =>
                new UTxO({
                    utxoRef: {
                        id: txHash,
                        index: i
                     },
                    resolved: o
                })
            )
        );
        return txHash;
    }

    addUtxos( utxos: UTxO[] ): void
    {
        for( const utxo of utxos )
        {
            const ref = utxo.utxoRef.toString();
            this.utxos.set( ref, utxo );

            const addr = utxo.resolved.address.toString();
            if( !this.addrIdx.has( addr ) ) this.addrIdx.set( addr, new Set() );
            this.addrIdx.get( addr )!.add( ref );

            const valueMap = utxo.resolved.value.map;
            for( const { policy, assets } of valueMap )
            {
                if( typeof policy === "string" ) continue;
                const policyStr = policy.toString();
                for( const { name } of assets )
                {
                    const unit = policyStr + toHex( name );
                    if( !this.assetIdx.has( unit ) ) this.assetIdx.set( unit, new Map() );
                    const unitMap = this.assetIdx.get( unit )!;
                    if( !unitMap.has( addr ) ) unitMap.set( addr, 0n );
                    unitMap.set(
                        addr,
                        (unitMap.get( addr ) ?? 0n) + utxo.resolved.value.get( policy, name )
                    );
                }
            }
        }
    }

    removeUtxos( _refs: CanBeTxOutRef[] ): boolean
    {
        const rollbackUtxos: Map<TxOutRefStr, UTxO> = new Map();

        const self = this;
        function rollback()
        {
            for( const [ ref, utxo ] of rollbackUtxos.entries() )
            self.utxos.set( ref, utxo );
        }

        const refs = _refs.map( forceTxOutRefStr );
        // get utxos before removing, so we can update the indexes
        const removedUtxos: UTxO[] = [];
        
        for( const ref of refs )
        {
            const utxo = this.utxos.get( ref );
            if( !utxo )
            {
                rollback();
                return false;
            }
            rollbackUtxos.set( ref, utxo );
            removedUtxos.push( utxo );
            this.utxos.delete( ref );
        }

        for( const utxo of removedUtxos )
        {
            const addr = utxo.resolved.address.toString();
            const ref = utxo.utxoRef.toString();

            //*
            this.addrIdx.get( addr )!.delete( utxo.utxoRef.toString() );
            /*/
            if( !this.addrIdx.get( addr )!.delete( utxo.utxoRef.toString() ) )
            throw new Error("Inconsistent state: utxo ref not found in addr index");
            //*/

            const valueMap = utxo.resolved.value.map;
            for( const { policy, assets } of valueMap )
            {
                if( typeof policy === "string" ) continue;
                const policyStr = policy.toString();
                for( const { name } of assets )
                {
                    const unit = policyStr + toHex( name );

                    if( !this.assetIdx.has( unit ) ) this.assetIdx.set( unit, new Map() );
                    const unitMap = this.assetIdx.get( unit )!;

                    unitMap.set(
                        addr,
                        (unitMap.get( addr ) ?? 0n) - utxo.resolved.value.get( policy, name )
                    );
                    if( unitMap.get( addr ) === 0n ) unitMap.delete( addr );
                }
            }
        }

        return true;
    }

    assetAddresses(assetUnit: string): Promise<AddrStrAndQuantity[]> {
        return Promise.resolve( this.assetAddressesSync( assetUnit ) );
    }
    assetAddressesSync( unit: string ): AddrStrAndQuantity[]
    {
        const unitMap = this.assetIdx.get( unit );
        if( !unitMap ) return [];

        const result: AddrStrAndQuantity[] = [];
        for( const [ addr, quantity ] of unitMap.entries() ) {
            result.push({
                address: addr as AddressStr,
                quantity: quantity.toString() as `${bigint}`
            });
        }

        return result;
    }

    addressUtxos( address: Address | string ): Promise<UTxO[]> {
        return Promise.resolve( this.addressUtxosSync( address ) );
    }
    addressUtxosSync( address: Address | string ): UTxO[]
    {
        address = address.toString();
        const refs = this.addrIdx.get( address as any );
        if( !refs ) return [];
        const result: UTxO[] = [];
        for( const ref of refs ) {
            const utxo = this.utxos.get( ref );
            if( utxo ) result.push( utxo );
        }
        return result;
    }

    addressAssetUtxos(address: string, asset: string): Promise<UTxO[]> {
        return Promise.resolve( this.addressAssetUtxosSync( address, asset ) );
    }
    addressAssetUtxosSync( address: string, assetUnit: string ): UTxO[]
    {
        const refs = this.addrIdx.get( address as any );
        if( !refs ) return [];
        const asset = Asset.from( assetUnit );
        const result: UTxO[] = [];
        for( const ref of refs ) {
            const utxo = this.utxos.get( ref );
            if(
                utxo 
                && utxo.resolved.value.get( asset.policy, asset.tokenName )
            ) result.push( utxo );
        }
        return result;
    }

    toCbor(): Uint8Array
    {
        return Cbor.encode(
            new CborArray([
                new CborMap(
                    [ ...this.utxos.entries() ].map(([ ref, utxo ]) => ({
                        k: new CborText( ref ),
                        v: utxo.toCborObj(),
                    }) )
                ),
                new CborMap(
                    [ ...this.addrIdx.entries() ].map(([ addr, refSet ]) => ({
                        k: new CborText( addr ),
                        v: new CborArray([ ...refSet ].map( r => new CborText( r ) )),
                    }) )
                ),
                new CborMap(
                    [ ...this.assetIdx.entries() ].map(([ unit, addrMap ]) => ({
                        k: new CborText( unit ),
                        v: new CborMap(
                            [ ...addrMap.entries() ].map(([ addr, quantity ]) => ({
                                k: new CborText( addr ),
                                v: new CborUInt( quantity ),
                            }) )
                        ),
                    }) )
                )
            ])
        )
    }

    loadCbor( cbor: CanBeCborString ): void
    {
        return this.loadCborObj( Cbor.parse( forceCborString( cbor ) ) );
    }
    loadCborObj( cbor: CborObj ): void
    {
        if( !( cbor instanceof CborArray ) ) throw new Error("Invalid CBOR format");
        if( cbor.array.length !== 3 ) throw new Error("Invalid CBOR format");

        const [ utxosMap, addrIdxMap, assetIdxMap ] = cbor.array;
        if( !( utxosMap instanceof CborMap ) ) throw new Error("Invalid CBOR format");
        if( !( addrIdxMap instanceof CborMap ) ) throw new Error("Invalid CBOR format");
        if( !( assetIdxMap instanceof CborMap ) ) throw new Error("Invalid CBOR format");

        // this.utxos.clear();
        for( const { k: refCbor, v: utxoCbor } of utxosMap.map ) {
            if( !( refCbor instanceof CborText ) ) throw new Error("Invalid CBOR format");
            const ref = refCbor.text;
            const utxo = UTxO.fromCborObj( utxoCbor );
            this.utxos.set( ref as TxOutRefStr, utxo );
        }

        // this.addrIdx.clear();
        for( const { k: addrCbor, v: refSetCbor } of addrIdxMap.map ) {
            if( !( addrCbor instanceof CborText ) ) throw new Error("Invalid CBOR format");
            if( !( refSetCbor instanceof CborArray ) ) throw new Error("Invalid CBOR format");
            const addr = addrCbor.text;
            const refSet = new Set<TxOutRefStr>();
            for( const refCbor of refSetCbor.array ) {
                if( !( refCbor instanceof CborText ) ) throw new Error("Invalid CBOR format");
                refSet.add( refCbor.text as TxOutRefStr );
            }
            this.addrIdx.set( addr as AddressStr, refSet );
        }

        // this.assetIdx.clear();
        for( const { k: unitCbor, v: addrMapCbor } of assetIdxMap.map ) {
            if( !( unitCbor instanceof CborText ) ) throw new Error("Invalid CBOR format");
            if( !( addrMapCbor instanceof CborMap ) ) throw new Error("Invalid CBOR format");
            const unit = unitCbor.text;
            const addrMap = new Map<AddressStr, bigint>();
            for( const { k: addrCbor, v: quantityCbor } of addrMapCbor.map ) {
                if( !( addrCbor instanceof CborText ) ) throw new Error("Invalid CBOR format");
                if( !( quantityCbor instanceof CborUInt ) ) throw new Error("Invalid CBOR format");
                addrMap.set( addrCbor.text as AddressStr, quantityCbor.num );
            }
            this.assetIdx.set( unit, addrMap );
        }
    }
}