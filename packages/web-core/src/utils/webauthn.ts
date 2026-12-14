/**
 * WebAuthn / FIDO2 Passkey 浏览器原生 `navigator.credentials` 编解码与认证/注册封装（零第三方依赖）。
 * 兼容标准 `getPublicKey()` 与 CBOR `attestationObject` COSE EC2 P-256 公钥提取回退，确保跨浏览器严格输出 DER SPKI。
 */

const P256_SPKI_PREFIX = new Uint8Array([
  0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
  0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04,
]);

/**
 * 将 Base64URL 字符串解码为 `Uint8Array`。
 */
export function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const bin = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/**
 * 将 `ArrayBuffer` 或 `Uint8Array` 编码为无填充 Base64URL 字符串。
 */
export function bytesToBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * 极简确定性 CBOR 解码器（仅用于解析 WebAuthn `attestationObject` 与 COSE P-256 公钥映射）。
 */
function decodeCborItem(bytes: Uint8Array, offset: number): [unknown, number] {
  if (offset >= bytes.length) {
    throw new Error('Unexpected end of CBOR buffer');
  }
  const initial = bytes[offset];
  const major = initial >> 5;
  const info = initial & 0x1f;
  let cursor = offset + 1;
  let length = 0;

  if (info < 24) {
    length = info;
  } else if (info === 24) {
    length = bytes[cursor];
    cursor += 1;
  } else if (info === 25) {
    length = (bytes[cursor] << 8) | bytes[cursor + 1];
    cursor += 2;
  } else if (info === 26) {
    length =
      bytes[cursor] * 0x1000000 +
      ((bytes[cursor + 1] << 16) | (bytes[cursor + 2] << 8) | bytes[cursor + 3]);
    cursor += 4;
  } else {
    throw new Error('Unsupported CBOR length encoding');
  }

  if (major === 0) return [length, cursor];
  if (major === 1) return [-1 - length, cursor];
  if (major === 2) {
    const slice = bytes.slice(cursor, cursor + length);
    return [slice, cursor + length];
  }
  if (major === 3) {
    const str = new TextDecoder().decode(bytes.slice(cursor, cursor + length));
    return [str, cursor + length];
  }
  if (major === 4) {
    const arr: unknown[] = [];
    for (let i = 0; i < length; i += 1) {
      const [val, next] = decodeCborItem(bytes, cursor);
      arr.push(val);
      cursor = next;
    }
    return [arr, cursor];
  }
  if (major === 5) {
    const map = new Map<unknown, unknown>();
    for (let i = 0; i < length; i += 1) {
      const [k, afterK] = decodeCborItem(bytes, cursor);
      const [v, afterV] = decodeCborItem(bytes, afterK);
      map.set(k, v);
      cursor = afterV;
    }
    return [map, cursor];
  }
  return [null, cursor];
}

/**
 * 从 `attestationObject` 提取 `authData` 与 ES256 (P-256) DER SPKI 公钥（当 `getPublicKey()` 缺失时回退）。
 */
export function extractSpkiAndAuthDataFromAttestation(attestationBuffer: ArrayBuffer): {
  authData: Uint8Array;
  spkiBytes: Uint8Array;
} {
  const [root] = decodeCborItem(new Uint8Array(attestationBuffer), 0);
  if (!(root instanceof Map)) {
    throw new Error('Invalid WebAuthn attestationObject CBOR map');
  }
  const authData = root.get('authData');
  if (!(authData instanceof Uint8Array) || authData.length < 55) {
    throw new Error('WebAuthn attestationObject missing attestedCredentialData');
  }
  // authData: 32 bytes rpIdHash + 1 byte flags + 4 bytes signCount + 16 bytes aaguid + 2 bytes credIdLen
  const credIdLen = (authData[53] << 8) | authData[54];
  const coseKeyOffset = 55 + credIdLen;
  const [coseKey] = decodeCborItem(authData, coseKeyOffset);
  if (!(coseKey instanceof Map)) {
    throw new Error('Invalid COSE credentialPublicKey');
  }
  // COSE EC2 P-256: kty(1)=2, alg(3)=-7, crv(-1)=1, x(-2)=32B, y(-3)=32B
  const x = coseKey.get(-2);
  const y = coseKey.get(-3);
  if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array) || x.length !== 32 || y.length !== 32) {
    throw new Error('Unsupported Passkey algorithm: ES256 (P-256) hardware key required');
  }
  const spkiBytes = new Uint8Array(P256_SPKI_PREFIX.length + 64);
  spkiBytes.set(P256_SPKI_PREFIX, 0);
  spkiBytes.set(x, P256_SPKI_PREFIX.length);
  spkiBytes.set(y, P256_SPKI_PREFIX.length + 32);
  return { authData, spkiBytes };
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.PublicKeyCredential) &&
    Boolean(navigator.credentials)
  );
}

export interface ServerPasskeyLoginOptions {
  challenge_id: string;
  publicKey: {
    challenge: string;
    rpId: string;
    timeout?: number;
    userVerification?: UserVerificationRequirement;
    allowCredentials?: Array<{ type: 'public-key'; id: string }>;
  };
}

export interface ServerPasskeyRegisterOptions {
  challenge_id: string;
  publicKey: {
    challenge: string;
    rp: { name: string; id: string };
    user: { id: string; name: string; displayName: string };
    pubKeyCredParams: PublicKeyCredentialParameters[];
    timeout?: number;
    attestation?: AttestationConveyancePreference;
    authenticatorSelection?: AuthenticatorSelectionCriteria;
    excludeCredentials?: Array<{ type: 'public-key'; id: string }>;
  };
}

/**
 * 调用浏览器硬件安全密钥 / Touch ID / Face ID 执行 Passkey 登录签名。
 * 严格对齐后端 `auth_routes.rs` 返回的 `publicKey` 驼峰契约，缺失时显式闭合报错。
 */
export async function invokeBrowserPasskeyLogin(options: ServerPasskeyLoginOptions): Promise<{
  challenge_id: string;
  credential_id: string;
  authenticator_data: string;
  client_data_json: string;
  signature: string;
}> {
  if (!isWebAuthnSupported()) {
    throw new Error('WebAuthn Passkey is not supported in this browser context');
  }

  const pk = options?.publicKey;
  if (!pk || typeof pk.challenge !== 'string' || !pk.challenge) {
    throw new Error('Malformed WebAuthn login options: missing publicKey.challenge');
  }
  const allowCredentials: PublicKeyCredentialDescriptor[] | undefined =
    pk.allowCredentials?.map((item) => ({
      type: 'public-key',
      id: base64UrlToBytes(item.id) as BufferSource,
    }));

  const cred = (await navigator.credentials.get({
    publicKey: {
      challenge: base64UrlToBytes(pk.challenge) as BufferSource,
      rpId: pk.rpId,
      timeout: pk.timeout ?? 60_000,
      userVerification: pk.userVerification ?? 'preferred',
      ...(allowCredentials && allowCredentials.length > 0 ? { allowCredentials } : {}),
    },
  })) as PublicKeyCredential | null;

  if (!cred) {
    throw new Error('Passkey authentication cancelled');
  }

  const assertion = cred.response as AuthenticatorAssertionResponse;
  return {
    challenge_id: options.challenge_id,
    credential_id: bytesToBase64Url(cred.rawId),
    authenticator_data: bytesToBase64Url(assertion.authenticatorData),
    client_data_json: bytesToBase64Url(assertion.clientDataJSON),
    signature: bytesToBase64Url(assertion.signature),
  };
}

/**
 * 调用浏览器硬件安全密钥创建绑定新 Passkey 公钥凭据，严格提取 SPKI 公钥与 `authenticator_data`。
 */
export async function invokeBrowserPasskeyRegistration(
  options: ServerPasskeyRegisterOptions,
  label: string
): Promise<{
  challenge_id: string;
  label: string;
  credential_id: string;
  public_key_spki: string;
  client_data_json: string;
  authenticator_data: string;
}> {
  if (!isWebAuthnSupported()) {
    throw new Error('WebAuthn Passkey is not supported in this browser context');
  }

  const pk = options?.publicKey;
  if (!pk || typeof pk.challenge !== 'string' || !pk.challenge || !pk.user) {
    throw new Error('Malformed WebAuthn registration options: missing publicKey payload');
  }
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: base64UrlToBytes(pk.challenge) as BufferSource,
      rp: pk.rp,
      user: {
        id: base64UrlToBytes(pk.user.id) as BufferSource,
        name: pk.user.name,
        displayName: pk.user.displayName,
      },
      pubKeyCredParams: pk.pubKeyCredParams,
      timeout: pk.timeout ?? 60_000,
      attestation: pk.attestation ?? 'none',
      authenticatorSelection: pk.authenticatorSelection,
      excludeCredentials: pk.excludeCredentials?.map((item) => ({
        type: 'public-key',
        id: base64UrlToBytes(item.id) as BufferSource,
      })),
    },
  })) as PublicKeyCredential | null;

  if (!cred) {
    throw new Error('Passkey registration cancelled');
  }

  const resp = cred.response as AuthenticatorAttestationResponse & {
    getPublicKey?: () => ArrayBuffer | null;
    getAuthenticatorData?: () => ArrayBuffer;
  };
  const nativeSpki = resp.getPublicKey?.() ?? null;
  const nativeAuthData = resp.getAuthenticatorData?.() ?? null;

  let spkiBytes: Uint8Array | null = nativeSpki ? new Uint8Array(nativeSpki) : null;
  let authDataBytes: Uint8Array | null = nativeAuthData ? new Uint8Array(nativeAuthData) : null;

  if (!spkiBytes || spkiBytes.length === 0 || !authDataBytes || authDataBytes.length === 0) {
    const parsed = extractSpkiAndAuthDataFromAttestation(resp.attestationObject);
    if (!spkiBytes || spkiBytes.length === 0) {
      spkiBytes = parsed.spkiBytes;
    }
    if (!authDataBytes || authDataBytes.length === 0) {
      authDataBytes = parsed.authData;
    }
  }

  return {
    challenge_id: options.challenge_id,
    label,
    credential_id: bytesToBase64Url(cred.rawId),
    public_key_spki: bytesToBase64Url(spkiBytes),
    client_data_json: bytesToBase64Url(resp.clientDataJSON),
    authenticator_data: bytesToBase64Url(authDataBytes),
  };
}
