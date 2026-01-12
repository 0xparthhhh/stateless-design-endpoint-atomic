import FormDataNode from "form-data";
import fetch from "node-fetch";

const PINATA_JWT = process.env.PINATA_JWT || "";
const PINATA_API_KEY = process.env.PINATA_API_KEY || "";
const PINATA_SECRET_KEY = process.env.PINATA_SECRET_KEY || "";

/**
 * IPFS Service
 * Handles uploading calldata to IPFS via Pinata
 */
export class IPFSService {
  /**
   * Upload data to IPFS via Pinata
   * @param data - Data to upload (Buffer or string)
   * @returns IPFS hash (CID)
   */
  static async uploadToIPFS(data: Buffer | string): Promise<string> {
    const dataBuffer = typeof data === "string" ? Buffer.from(data) : data;

    // Try Pinata first
    if (PINATA_JWT || (PINATA_API_KEY && PINATA_SECRET_KEY)) {
      try {
        const formData = new FormDataNode();
        formData.append("file", dataBuffer, {
          filename: "calldata.bin",
          contentType: "application/octet-stream",
        });

        const headers: any = formData.getHeaders();
        if (PINATA_JWT) {
          headers.Authorization = `Bearer ${PINATA_JWT}`;
        } else {
          headers.pinata_api_key = PINATA_API_KEY;
          headers.pinata_secret_api_key = PINATA_SECRET_KEY;
        }

        const response = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
          method: "POST",
          headers,
          body: formData as any,
        });

        if (!response.ok) {
          const errorText = await response.text();
          throw new Error(`Pinata upload failed: ${response.status} - ${errorText}`);
        }

        const result = await response.json();
        return result.IpfsHash;
      } catch (error: any) {
        console.warn(`Pinata upload failed: ${error.message}, using fallback...`);
        // Fall through to fallback
      }
    }

    // Fallback: Use IPFS gateway (local or public)
    // This is a simplified fallback - in production you might want to use a different service
    throw new Error("IPFS upload failed. Please configure PINATA_JWT or PINATA_API_KEY + PINATA_SECRET_KEY");
  }

  /**
   * Fetch data from IPFS
   * @param ipfsHash - IPFS hash (CID)
   * @returns Data as Buffer
   */
  static async fetchFromIPFS(ipfsHash: string): Promise<Buffer> {
    const ipfsUrl = `https://ipfs.io/ipfs/${ipfsHash}`;

    let retries = 3;
    while (retries > 0) {
      try {
        const response = await fetch(ipfsUrl, {
          timeout: 30000,
        } as any);

        if (!response.ok) {
          throw new Error(`IPFS gateway failed: ${response.status}`);
        }

        const arrayBuffer = await response.arrayBuffer();
        return Buffer.from(arrayBuffer);
      } catch (error: any) {
        retries--;
        if (retries === 0) {
          throw new Error(`IPFS fetch failed after 3 attempts: ${error.message}`);
        }
        // Wait before retry
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }

    throw new Error("IPFS fetch failed");
  }
}

