import {createHash,createPrivateKey,createPublicKey,sign,verify,type KeyObject} from "node:crypto";
import {lstat,readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";

export type Subject={
  workerId:string;version:string;sourceSha256:string;contractSha256:string;
  suite:string;passed:number;total:number;
};
export type WorkerIssuer={id:string;privateKey:KeyObject;publicKey:KeyObject};
type Body={kind:"eaiwork-worker-certificate-v1";issuer:string;keyId:string;subject:Subject};

const hash=(value:string|Buffer)=>createHash("sha256").update(value).digest("hex");
const idPattern=/^[a-z][a-z0-9._-]{2,79}$/;
function canonical(x:unknown):string{
  if(x===null||typeof x==="string"||typeof x==="boolean"||typeof x==="number"&&Number.isFinite(x))return JSON.stringify(x);
  if(Array.isArray(x))return "["+[...x].map(canonical).join(",")+"]";
  if(!x||typeof x!=="object"||Object.getPrototypeOf(x)!==Object.prototype)throw new Error("non-JSON certificate input");
  return "{"+Object.keys(x).sort().map(k=>JSON.stringify(k)+":"+canonical((x as Record<string,unknown>)[k])).join(",")+"}";
}
const keyId=(key:KeyObject)=>{
  if(key.type!=="public"||key.asymmetricKeyType!=="ed25519")throw new Error("trusted Ed25519 public key required");
  return hash(key.export({format:"der",type:"spki"}));
};

export async function workerIssuerFromEnvironment(env:NodeJS.ProcessEnv):Promise<WorkerIssuer|undefined>{
  const {EAI_WORKER_ISSUER:id,EAI_WORKER_SIGN_KEY:secret,EAI_WORKER_VERIFY_KEY:publicPath,
    EAI_REQUIRE_WORKER_CERTIFICATE:required}=env;
  if(required!==undefined&&required!=="0"&&required!=="1")throw new Error("invalid worker certificate setting");
  if(!id&&!secret&&!publicPath&&required!=="1")return undefined;
  if(!id||!idPattern.test(id)||!secret||!publicPath)
    throw new Error("worker certificate requires issuer ID and both worker key paths");
  const privateKey=createPrivateKey(await readFile(secret));
  const publicKey=createPublicKey(await readFile(publicPath));
  if(privateKey.asymmetricKeyType!=="ed25519"||keyId(createPublicKey(privateKey))!==keyId(publicKey))
    throw new Error("worker certificate signing key does not match the trusted public key");
  return {id,privateKey,publicKey};
}

type ContractIdentity={id:string;version:string;testSuite?:string};
type BuildProof={suite:string;passed:number;total:number;sourceSha256:string};
export function workerCertificateSubject(contract:ContractIdentity,source:Buffer|string,proof:BuildProof):Subject{
  const c=contract;
  if(!c||!idPattern.test(c.id)||!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(c.version)||
     typeof proof.suite!=="string"||!proof.suite||
     c.testSuite!==proof.suite||!Number.isSafeInteger(proof.passed)||proof.passed<1||proof.passed!==proof.total||
     proof.sourceSha256!==hash(source))throw new Error("worker certificate subject lacks matching code, contract and test evidence");
  return {workerId:c.id,version:c.version,sourceSha256:proof.sourceSha256,contractSha256:hash(canonical(c)),
    suite:proof.suite,passed:proof.passed,total:proof.total};
}

export function verifyWorkerCertificate(certificate:unknown,expected:Subject,issuer:string,publicKey:KeyObject){
  if(!certificate||typeof certificate!=="object"||Array.isArray(certificate))return false;
  const {body,signature}=certificate as {body:Body;signature:string};
  try{
    if(Object.keys(certificate).length!==2||!body||typeof signature!=="string"||
       !/^[A-Za-z0-9+/]{86}==$/.test(signature))return false;
    const expectedBody:Body={kind:"eaiwork-worker-certificate-v1",issuer,keyId:keyId(publicKey),subject:expected};
    if(canonical(body)!==canonical(expectedBody))return false;
    return verify(null,Buffer.from(canonical(body)),publicKey,Buffer.from(signature,"base64"));
  }catch{return false}
}

async function writeOnce(path:string,content:string){
  try{await writeFile(path,content,{encoding:"utf8",flag:"wx",mode:0o600})}
  catch(e:any){
    if(e?.code!=="EEXIST")throw e;
    if(!(await lstat(path)).isFile()||await readFile(path,"utf8")!==content)
      throw new Error("worker contract or certificate differs from the verified build");
  }
}

/** Internal builder call: checked bytes and executed fixtures only. Does not confer permissions. */
export async function persistWorkerProof(dir:string,contract:ContractIdentity,source:string,proof:BuildProof,issuer?:WorkerIssuer){
  const subject=workerCertificateSubject(contract,source,proof);
  await writeOnce(join(dir,"contract.json"),canonical(contract)+"\n");
  if(!issuer){
    const signed=await lstat(join(dir,"certificate.json")).then(()=>true,(e:any)=>{
      if(e.code==="ENOENT")return false;throw e;
    });
    if(signed)throw new Error("signed worker requires its configured issuer; refusing to downgrade");
    return {state:"unsigned" as const,subject};
  }
  if(!idPattern.test(issuer.id)||issuer.privateKey.asymmetricKeyType!=="ed25519"||
     keyId(createPublicKey(issuer.privateKey))!==keyId(issuer.publicKey))throw new Error("invalid worker certificate issuer");
  const body:Body={kind:"eaiwork-worker-certificate-v1",issuer:issuer.id,keyId:keyId(issuer.publicKey),subject};
  const signature=sign(null,Buffer.from(canonical(body)),issuer.privateKey).toString("base64");
  const certificate={body,signature};
  if(!verifyWorkerCertificate(certificate,subject,issuer.id,issuer.publicKey))
    throw new Error("worker certificate signature could not be verified");
  await writeOnce(join(dir,"certificate.json"),JSON.stringify(certificate,null,2)+"\n");
  return {state:"signed" as const,subject,issuer:issuer.id,keyId:body.keyId};
}

export async function verifyWorkerBundle(dir:string,issuer:string,publicKey:KeyObject){
  const read=(name:string)=>readFile(join(dir,name),"utf8");
  const contract=JSON.parse(await read("contract.json"));
  const manifest=JSON.parse(await read("manifest.json"));
  const proof={suite:manifest.suite,sourceSha256:manifest.sourceSha256,
    passed:manifest.tests?.passed??manifest.passed,total:manifest.tests?.total??manifest.passed};
  const subject=workerCertificateSubject(contract,await read("worker.ts"),proof);
  if(!verifyWorkerCertificate(JSON.parse(await read("certificate.json")),subject,issuer,publicKey))
    throw new Error("worker certificate does not match the trusted issuer, contract, source and test evidence");
  return subject;
}
