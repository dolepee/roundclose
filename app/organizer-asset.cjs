'use strict';
const {Asset,Networks,StrKey}=require('@stellar/stellar-sdk');
const NATIVE_TESTNET_SAC=Asset.native().contractId(Networks.TESTNET);
const nativeTestnetAsset=contract=>contract===NATIVE_TESTNET_SAC;
function exactTestnetAsset(contract,issuer){
 if(nativeTestnetAsset(contract))return issuer===undefined||issuer===''?Asset.native():null;
 if(typeof issuer!=='string'||!StrKey.isValidEd25519PublicKey(issuer))return null;
 const asset=new Asset('RCUSD',issuer);
 return asset.contractId(Networks.TESTNET)===contract?asset:null;
}
module.exports={NATIVE_TESTNET_SAC,nativeTestnetAsset,exactTestnetAsset};
