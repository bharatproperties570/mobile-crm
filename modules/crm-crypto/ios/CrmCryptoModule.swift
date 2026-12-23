import CryptoKit
import ExpoModulesCore
import Foundation

internal final class CrmCryptoInvalidInputException: GenericException<String> {
  override var reason: String { param }
}

internal final class CrmCryptoAuthFailedException: GenericException<String> {
  override var reason: String { param }
}

public final class CrmCryptoModule: Module {
  private static let expectedKeyBytes = 32
  private static let expectedIvBytes = 12
  private static let expectedTagBytes = 16

  public func definition() -> ModuleDefinition {
    Name("CrmCrypto")

    AsyncFunction("encryptAes256Gcm") {
      (keyBase64: String, ivBase64: String, plaintextBase64: String, aadBase64: String?) -> [String: String] in
      var keyData = try self.decodeStrictBase64(keyBase64, field: "key")
      defer { self.zeroData(&keyData) }
      guard keyData.count == Self.expectedKeyBytes else {
        throw CrmCryptoInvalidInputException("AES-256-GCM requires a 32-byte key")
      }

      let ivData = try self.decodeStrictBase64(ivBase64, field: "iv")
      guard ivData.count == Self.expectedIvBytes else {
        throw CrmCryptoInvalidInputException("AES-256-GCM requires a 12-byte IV")
      }

      var plaintextData = try self.decodeStrictBase64(plaintextBase64, field: "plaintext")
      defer { self.zeroData(&plaintextData) }
      let aadData: Data? = try aadBase64.map { try self.decodeStrictBase64($0, field: "aad") }

      let key = SymmetricKey(data: keyData)
      let nonce: AES.GCM.Nonce
      do {
        nonce = try AES.GCM.Nonce(data: ivData)
      } catch {
        throw CrmCryptoInvalidInputException("Invalid AES-GCM nonce")
      }

      let sealedBox: AES.GCM.SealedBox
      do {
        if let aad = aadData, !aad.isEmpty {
          sealedBox = try AES.GCM.seal(plaintextData, using: key, nonce: nonce, authenticating: aad)
        } else {
          sealedBox = try AES.GCM.seal(plaintextData, using: key, nonce: nonce)
        }
      } catch {
        throw CrmCryptoAuthFailedException("AES-256-GCM encryption failed")
      }

      guard sealedBox.tag.count == Self.expectedTagBytes else {
        throw CrmCryptoAuthFailedException("AES-256-GCM produced unexpected tag length")
      }

      return [
        "ciphertextBase64": sealedBox.ciphertext.base64EncodedString(),
        "tagBase64": sealedBox.tag.base64EncodedString(),
      ]
    }

    AsyncFunction("decryptAes256Gcm") {
      (keyBase64: String, ivBase64: String, ciphertextBase64: String, tagBase64: String, aadBase64: String?) -> String in
      var keyData = try self.decodeStrictBase64(keyBase64, field: "key")
      defer { self.zeroData(&keyData) }
      guard keyData.count == Self.expectedKeyBytes else {
        throw CrmCryptoInvalidInputException("AES-256-GCM requires a 32-byte key")
      }

      let ivData = try self.decodeStrictBase64(ivBase64, field: "iv")
      guard ivData.count == Self.expectedIvBytes else {
        throw CrmCryptoInvalidInputException("AES-256-GCM requires a 12-byte IV")
      }

      let ciphertextData = try self.decodeStrictBase64(ciphertextBase64, field: "ciphertext")
      let tagData = try self.decodeStrictBase64(tagBase64, field: "tag")
      guard tagData.count == Self.expectedTagBytes else {
        throw CrmCryptoInvalidInputException("AES-256-GCM requires a 16-byte authentication tag")
      }

      let aadData: Data? = try aadBase64.map { try self.decodeStrictBase64($0, field: "aad") }

      let key = SymmetricKey(data: keyData)
      let nonce: AES.GCM.Nonce
      let sealedBox: AES.GCM.SealedBox
      do {
        nonce = try AES.GCM.Nonce(data: ivData)
        sealedBox = try AES.GCM.SealedBox(nonce: nonce, ciphertext: ciphertextData, tag: tagData)
      } catch {
        throw CrmCryptoInvalidInputException("Malformed AES-256-GCM sealed payload")
      }

      do {
        var plaintextData: Data
        if let aad = aadData, !aad.isEmpty {
          plaintextData = try AES.GCM.open(sealedBox, using: key, authenticating: aad)
        } else {
          plaintextData = try AES.GCM.open(sealedBox, using: key)
        }
        defer { self.zeroData(&plaintextData) }
        return plaintextData.base64EncodedString()
      } catch {
        throw CrmCryptoAuthFailedException("AES-256-GCM authentication tag verification failed")
      }
    }
  }

  private func decodeStrictBase64(_ encoded: String, field: String) throws -> Data {
    if encoded.isEmpty {
      return Data()
    }
    guard encoded.count % 4 == 0,
      let data = Data(base64Encoded: encoded),
      data.base64EncodedString() == encoded
    else {
      throw CrmCryptoInvalidInputException("Invalid Base64 input for \(field)")
    }
    return data
  }

  private func zeroData(_ data: inout Data) {
    if !data.isEmpty {
      data.resetBytes(in: 0..<data.count)
    }
  }
}
