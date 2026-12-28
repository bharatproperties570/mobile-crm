import { requireOptionalNativeModule } from 'expo-modules-core';

export interface NativeAesGcmEncryptParams {
  keyBase64: string;
  ivBase64: string;
  plaintextBase64: string;
  aadBase64?: string | null;
}

export interface NativeAesGcmEncryptResult {
  ciphertextBase64: string;
  tagBase64: string;
}

export interface NativeAesGcmDecryptParams {
  keyBase64: string;
  ivBase64: string;
  ciphertextBase64: string;
  tagBase64: string;
  aadBase64?: string | null;
}

export interface NativeCrmCryptoModule {
  encryptAes256Gcm(
    keyBase64: string,
    ivBase64: string,
    plaintextBase64: string,
    aadBase64: string | null
  ): Promise<NativeAesGcmEncryptResult>;
  decryptAes256Gcm(
    keyBase64: string,
    ivBase64: string,
    ciphertextBase64: string,
    tagBase64: string,
    aadBase64: string | null
  ): Promise<string>;
}

const nativeModule = requireOptionalNativeModule<NativeCrmCryptoModule>('CrmCrypto');

export function getNativeCrmCryptoModule(): NativeCrmCryptoModule | null {
  return nativeModule ?? null;
}

export function isCrmCryptoAvailable(): boolean {
  return Boolean(
    nativeModule &&
      typeof nativeModule.encryptAes256Gcm === 'function' &&
      typeof nativeModule.decryptAes256Gcm === 'function'
  );
}

export default nativeModule;
