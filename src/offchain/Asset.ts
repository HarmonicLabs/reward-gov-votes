import { blake2b_256, concatUint8Array, Data, DataB, DataConstr, fromHex, Hash32, toHex, uint8ArrayEq } from "@harmoniclabs/buildooor";

const enum Ord {
    LT = -1,
    EQ = 0,
    GT = 1
}

export type CanBeAsset
    = IAsset
    | string // unit
    | Uint8Array // unit
    ;

export function canBeAsset( a: any ): a is CanBeAsset {
    if( typeof a === "string" ) {
        a = a.trim().toLowerCase();
        return (
            a.length >= 56 // ( 28 * 2 )
            && a.length <= 120 // ( 28 + 32 ) * 2
            && /^[0-9a-f]$/.test( a )
        );
    };
    if( a instanceof Uint8Array ) {
        return a.length >= 28 && a.length <= 60;
    }
    return isIAsset( a );
}

export interface IAsset {
    policy: Uint8Array;
    tokenName: Uint8Array;
}

export function isIAsset( a: any ): boolean {
    if( typeof a !== "object" || a === null ) return false;
    return (
        a.policy instanceof Uint8Array
        && a.policy.length === 28
        && a.tokenName instanceof Uint8Array
        && a.tokenName.length <= 32
    );
}

export class Asset
    implements IAsset
{
    readonly policy: Uint8Array;
    readonly tokenName: Uint8Array;

    constructor( asset: IAsset )
    {
        if( !Asset._isCorrectIAsset( asset ) ) throw new Error("invalid asset")
        this.policy = asset.policy;
        this.tokenName = asset.tokenName;
    }

    private static _isCorrectIAsset( asset: IAsset ): boolean
    {
        return (
            typeof asset === "object"
            && asset !== null
            && asset.policy instanceof Uint8Array
            && asset.policy.length === 28
            && asset.tokenName instanceof Uint8Array
            && asset.tokenName.length <= 32
        );
    }

    id(): Uint8Array {
        return Asset.id( this );
    }
    static id( asset: CanBeAsset ): Uint8Array {
        asset = Asset.from( asset );
        return blake2b_256(
            concatUint8Array(
                asset.policy,
                asset.tokenName
            )
        );
    }

    toData(): Data {
        return new DataConstr( 0, [
            new DataB( this.policy ),
            new DataB( this.tokenName )
        ]);
    }

    static fromData( data: Data | Hash32 | undefined ): Asset | undefined
    {
        if( !( data instanceof DataConstr ) ) return undefined;
        if(
            data.constr !== BigInt( 0 )
            || data.fields.length < 2
        ) return undefined;

        const [
            data_policy,
            data_tokenName
        ] = data.fields;

        if( !( data_policy instanceof DataB ) ) return undefined;
        if( !( data_tokenName instanceof DataB ) ) return undefined;

        return new Asset({
            policy: data_policy.bytes,
            tokenName: data_tokenName.bytes
        });
    }

    toJSON(): string {
        return this.toUnit();
    }

    toString(): string {
        return this.toUnit();
    }
    toUnit(): string {
        return toHex( this.policy ) + toHex( this.tokenName );
    }

    unit(): Uint8Array {
        return concatUint8Array( this.policy, this.tokenName );
    }

    eq( other: CanBeAsset ): boolean {
        other = other instanceof Asset ? other : Asset.from( other );
        return Asset.eq( this, other as Asset );
    }
    static eq( a: Asset, b: Asset ): boolean {
        return (
            uint8ArrayEq( a.policy, b.policy )
            && uint8ArrayEq( a.tokenName, b.tokenName )
        );
    }

    // alias for eq
    // LLMs seem to prefer this name (???)
    equals( other: CanBeAsset ): boolean {
        return this.eq( other );
    }

    lt( other: CanBeAsset ): boolean {
        other = other instanceof Asset ? other : Asset.from( other );
        return Asset.lt( this, other as Asset );
    }
    static lt( a: CanBeAsset, b: CanBeAsset ): boolean {
        return cmpAsset( Asset.from( a ), Asset.from( b ) ) === Ord.LT;
    }

    gt( other: CanBeAsset ): boolean {
        other = other instanceof Asset ? other : Asset.from( other );
        return Asset.gt( this, other as Asset );
    }
    static gt( a: Asset, b: Asset ): boolean {
        return cmpAsset( a, b ) === Ord.GT;
    }

    static cmp( a: CanBeAsset, b: CanBeAsset ): Ord {
        return cmpAsset( Asset.from( a ), Asset.from( b ) );
    }

    static from( a: CanBeAsset ): Asset {
        if( typeof a === "string" ) {
            a = a.trim().toLowerCase();
            const policy = a.slice(0, 56);
            const tokenName = a.slice(56);
            return new Asset({
                policy: fromHex( policy ),
                tokenName: fromHex( tokenName )
            });
        }
        if( a instanceof Uint8Array ) {
            const policy = a.subarray( 0, 28 );
            const tokenName = a.subarray( 28, 60 );
            return new Asset({
                policy,
                tokenName
            });
        }
        return new Asset(a);
    }

    static tryFrom( a: CanBeAsset ): Asset | undefined
    {
        if( typeof a === "string" )
        {
            a = a.trim().toLowerCase();
            if(
                a.length < 56
                || !/^[0-9A-Fa-f]+$/.test( a ) // is not hex
            ) return undefined;
            return Asset.from( a );
        }
        if( a instanceof Uint8Array ) {
            if( a.length < 28 ) return undefined;
            if( a.length > 60 ) return undefined;
            return Asset.from( a );
        }
        if( !Asset._isCorrectIAsset( a ) ) return undefined;
        return Asset.from( a );
    }
}

export function cmpAsset(
    a: IAsset,
    b: IAsset
): Ord {
    const aPolicy = toHex( a.policy );
    const bPolicy = toHex( b.policy );

    if( aPolicy < bPolicy ) return Ord.LT;
    if( aPolicy > bPolicy ) return Ord.GT;

    const aName = toHex( a.tokenName );
    const bName = toHex( b.tokenName );

    if( aName < bName ) return Ord.LT;
    if( aName > bName ) return Ord.GT;

    return Ord.EQ;
}

export function assetUnitStr(
    asset: IAsset
): string {
    return toHex( asset.policy ) + toHex( asset.tokenName );
}