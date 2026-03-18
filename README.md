# reward-votes

A Cardano Plutus V3 smart contract that incentivizes DRep governance participation by allowing anyone to lock ADA as a reward for a specific voter casting their vote on a given governance action.

Written in [Pebble](https://github.com/HarmonicLabs/pebble) and compiled to UPLC (flat format). Off-chain transaction building uses [buildooor](https://github.com/HarmonicLabs/reward-gov-votes/) (`@harmoniclabs/buildooor`).


## Build

make sure you have pebble 0.1.4 or higher on your machine

you can install pebble by running 
```bash
# or npm if you prefer
bun i -g @harmoniclabs/pebble-cli
```

check the version of pebble by running:

```bash
pebble -v
```

example output:
```
pebble-cli version:      0.1.4-dev1
pebble language version: 0.1.4-dev1
commit hash:             93fc186ba52179061b419fc8b47f3107a1acbc23
```

finally run:

```bash
pebble compile    # compiles index.pebble → out/out.flat
```

## How it works

A user (typically the **owner**) locks ADA at the script address, attaching a datum that specifies the **expected voter** (`Voter`). The contract is parameterized with:

- **`govActionId`** — the governance action the vote must target
- **`expiry`** — a POSIX timestamp after which the owner can reclaim the funds
- **`ownerPkh`** — the owner's public key hash

### Spend endpoints

| Endpoint         | Redeemer        | Description |
|------------------|-----------------|-------------|
| `rewardVote`     | `Constr(0, [])` | The expected voter (from datum) spends the UTxO by including their vote on `govActionId` in the transaction. The contract checks `tx.votes` to verify the vote is present. |
| `recoverExpired` | `Constr(1, [])` | After the expiry time, the owner can recover the locked ADA. Requires `tx.validityInterval.from > expiry`, exactly one output, and the output must go to the owner's address. |


## Project structure

```
src/
  index.pebble                      # On-chain contract (Pebble)
  offchain/
    constants.ts                     # Governance action ID
    getAppliedValidator.ts           # Applies contract parameters to the compiled UPLC
    readUser.ts                      # Reads wallet keys from secrets/
    Asset.ts                         # Native asset utility class
    StupidEmulator.ts                # In-memory UTxO emulator for local testing
    emulated/
      rewardVote.ts                  # Test: voter claims reward by voting
      recoverExpired.ts              # Test: owner recovers funds after expiry
      wrongUserVote.ts               # Test: wrong voter cannot claim (should fail)
    provider/
      blockfrost.example.ts          # Blockfrost provider template
      protocolParams/                # Protocol parameters adapter
dreps_mainnet.json                   # Mainnet DRep registry snapshot
pebble.config.json                   # Pebble compiler config
out/                                 # Compiled UPLC output (flat)
secrets/                             # Wallet keys (gitignored)
```

## Offchain Setup

1. Place wallet keys in `secrets/`:
   - `wallet.sk`, `wallet.pk`, `wallet.pkh`
   - `testnet-address.addr` or `mainnet-address.addr`

```
secrets
├── junk
│   ├── mainnet-address.addr
│   ├── testnet-address.addr
│   ├── wallet.pk
│   ├── wallet.pkh
│   └── wallet.sk
├── mainnet-address.addr
├── testnet-address.addr
├── wallet.pk
├── wallet.pkh
└── wallet.sk
```

the `junk` subfolder is only needed to test the `wrongUserVote` script

2. Copy `src/offchain/provider/blockfrost.example.ts` to `blockfrost.ts` and add your Blockfrost project ID.

## Run emulated tests

```bash
bun src/offchain/emulated/rewardVote.ts
bun src/offchain/emulated/recoverExpired.ts
bun src/offchain/emulated/wrongUserVote.ts
```