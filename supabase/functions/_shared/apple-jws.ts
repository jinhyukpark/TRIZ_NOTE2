import 'npm:reflect-metadata@0.2.2';
import { Buffer } from 'node:buffer';
import { decodeProtectedHeader, importSPKI, jwtVerify } from 'npm:jose@6.1.3';
import { BasicConstraintsExtension, X509Certificate } from 'npm:@peculiar/x509@2.1.0';

// SHA-256 fingerprints of Apple's published root certificates. The signed
// payload supplies x5c; a pinned root and verified leaf/intermediate chain
// must be established before its claims can be used.
const appleRootHashes = new Set([
  'b0b1730ecbc7ff4505142c49f1295e6eda6bcaed7e2c68c5be91b5a11001f024',
  'c2b9b042dd57830e7d117dac55ac8ae19407d38e41d88f3215bc3a890444a050',
  '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179',
]);

export async function verifyAppleJws(token: string): Promise<Record<string, unknown>> {
  if (token.length > 90000) throw new Error('JWS_TOO_LARGE');
  const header = decodeProtectedHeader(token);
  if (header.alg !== 'ES256' || !Array.isArray(header.x5c) || header.x5c.length !== 3
    || !header.x5c.every(x => typeof x === 'string' && x.length < 10000)) throw new Error('JWS_HEADER_INVALID');
  const [leafDer, intermediateDer, rootDer] = header.x5c.map(x => Buffer.from(x, 'base64'));
  const digest = await crypto.subtle.digest('SHA-256', rootDer);
  const rootHash = Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('');
  if (!appleRootHashes.has(rootHash)) throw new Error('JWS_ROOT_UNTRUSTED');
  const [leaf, intermediate, root] = [leafDer, intermediateDer, rootDer].map(x => new X509Certificate(x));
  const now = Date.now();
  if ([leaf, intermediate, root].some(x => x.notBefore.getTime() > now || x.notAfter.getTime() < now)) throw new Error('JWS_CERT_EXPIRED');
  if (leaf.issuer !== intermediate.subject || intermediate.issuer !== root.subject
    || !intermediate.getExtension<BasicConstraintsExtension>(BasicConstraintsExtension)?.ca
    || !root.getExtension<BasicConstraintsExtension>(BasicConstraintsExtension)?.ca
    || !leaf.getExtension('1.2.840.113635.100.6.11.1')
    || !intermediate.getExtension('1.2.840.113635.100.6.2.1')) throw new Error('JWS_CHAIN_INVALID');
  if (!await leaf.verify({ publicKey: intermediate.publicKey })
    || !await intermediate.verify({ publicKey: root.publicKey })) throw new Error('JWS_CHAIN_INVALID');
  const key = await importSPKI(leaf.publicKey.toString(), 'ES256');
  const { payload } = await jwtVerify(token, key, { algorithms: ['ES256'] });
  return payload as Record<string, unknown>;
}
