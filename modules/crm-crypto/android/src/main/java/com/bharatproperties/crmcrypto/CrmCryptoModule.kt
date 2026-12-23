package com.bharatproperties.crmcrypto

import android.util.Base64
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

class CrmCryptoModule : Module() {
  companion object {
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val KEY_ALGORITHM = "AES"
    private const val EXPECTED_KEY_BYTES = 32
    private const val EXPECTED_IV_BYTES = 12
    private const val EXPECTED_TAG_BYTES = 16
    private const val TAG_BITS = 128
  }

  override fun definition() = ModuleDefinition {
    Name("CrmCrypto")

    AsyncFunction("encryptAes256Gcm") {
      keyBase64: String,
      ivBase64: String,
      plaintextBase64: String,
      aadBase64: String? ->
      val keyBytes = decodeBase64Strict(keyBase64, "key")
      if (keyBytes.size != EXPECTED_KEY_BYTES) {
        throw CodedException("ERR_CRM_CRYPTO_INVALID_KEY", "AES-256-GCM requires a 32-byte key", null)
      }

      val ivBytes = decodeBase64Strict(ivBase64, "iv")
      if (ivBytes.size != EXPECTED_IV_BYTES) {
        throw CodedException("ERR_CRM_CRYPTO_INVALID_IV", "AES-256-GCM requires a 12-byte IV", null)
      }

      val plaintextBytes = decodeBase64Strict(plaintextBase64, "plaintext")
      val aadBytes = aadBase64?.let { decodeBase64Strict(it, "aad") }

      val cipher = Cipher.getInstance(TRANSFORMATION)
      val keySpec = SecretKeySpec(keyBytes, KEY_ALGORITHM)
      val gcmSpec = GCMParameterSpec(TAG_BITS, ivBytes)
      cipher.init(Cipher.ENCRYPT_MODE, keySpec, gcmSpec)
      if (aadBytes != null) {
        cipher.updateAAD(aadBytes)
      }

      val combined = cipher.doFinal(plaintextBytes)
      if (combined.size < EXPECTED_TAG_BYTES) {
        throw CodedException("ERR_CRM_CRYPTO_ENCRYPT_FAILED", "AES-256-GCM produced truncated output", null)
      }

      val ctLen = combined.size - EXPECTED_TAG_BYTES
      val ciphertext = combined.copyOfRange(0, ctLen)
      val tag = combined.copyOfRange(ctLen, combined.size)

      return@AsyncFunction mapOf(
        "ciphertextBase64" to Base64.encodeToString(ciphertext, Base64.NO_WRAP),
        "tagBase64" to Base64.encodeToString(tag, Base64.NO_WRAP)
      )
    }

    AsyncFunction("decryptAes256Gcm") {
      keyBase64: String,
      ivBase64: String,
      ciphertextBase64: String,
      tagBase64: String,
      aadBase64: String? ->
      val keyBytes = decodeBase64Strict(keyBase64, "key")
      if (keyBytes.size != EXPECTED_KEY_BYTES) {
        throw CodedException("ERR_CRM_CRYPTO_INVALID_KEY", "AES-256-GCM requires a 32-byte key", null)
      }

      val ivBytes = decodeBase64Strict(ivBase64, "iv")
      if (ivBytes.size != EXPECTED_IV_BYTES) {
        throw CodedException("ERR_CRM_CRYPTO_INVALID_IV", "AES-256-GCM requires a 12-byte IV", null)
      }

      val ciphertextBytes = decodeBase64Strict(ciphertextBase64, "ciphertext")
      val tagBytes = decodeBase64Strict(tagBase64, "tag")
      if (tagBytes.size != EXPECTED_TAG_BYTES) {
        throw CodedException("ERR_CRM_CRYPTO_INVALID_TAG", "AES-256-GCM requires a 16-byte authentication tag", null)
      }

      val aadBytes = aadBase64?.let { decodeBase64Strict(it, "aad") }
      val combined = ByteArray(ciphertextBytes.size + tagBytes.size)
      System.arraycopy(ciphertextBytes, 0, combined, 0, ciphertextBytes.size)
      System.arraycopy(tagBytes, 0, combined, ciphertextBytes.size, tagBytes.size)

      val cipher = Cipher.getInstance(TRANSFORMATION)
      val keySpec = SecretKeySpec(keyBytes, KEY_ALGORITHM)
      val gcmSpec = GCMParameterSpec(TAG_BITS, ivBytes)
      cipher.init(Cipher.DECRYPT_MODE, keySpec, gcmSpec)
      if (aadBytes != null) {
        cipher.updateAAD(aadBytes)
      }

      try {
        val plaintextBytes = cipher.doFinal(combined)
        return@AsyncFunction Base64.encodeToString(plaintextBytes, Base64.NO_WRAP)
      } catch (e: AEADBadTagException) {
        throw CodedException("ERR_CRM_CRYPTO_AUTH_FAILED", "AES-256-GCM authentication tag verification failed", e)
      }
    }
  }

  private fun decodeBase64Strict(input: String, field: String): ByteArray {
    try {
      return Base64.decode(input, Base64.NO_WRAP)
    } catch (e: IllegalArgumentException) {
      throw CodedException("ERR_CRM_CRYPTO_INVALID_BASE64", "Invalid Base64 input for $field", e)
    }
  }
}
