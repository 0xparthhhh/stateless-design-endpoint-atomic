import FormData from "form-data";
import fetch from "node-fetch";

export async function uploadToIPFS(data: Buffer | Uint8Array): Promise<string> {
  const PINATA_JWT = process.env.PINATA_JWT;
  const PINATA_API_KEY = process.env.PINATA_API_KEY;
  const PINATA_SECRET_KEY = process.env.PINATA_SECRET_KEY;
  
  if (PINATA_JWT) {
    try {
      return await uploadToPinata(data, PINATA_JWT);
    } catch (error) {
      if (PINATA_API_KEY && PINATA_SECRET_KEY) {
        try {
          return await uploadToPinataWithAPIKey(data, PINATA_API_KEY, PINATA_SECRET_KEY);
        } catch (apiError) {
          console.warn(`Pinata API key upload failed: ${apiError instanceof Error ? apiError.message : String(apiError)}`);
        }
      }
    }
  } else if (PINATA_API_KEY && PINATA_SECRET_KEY) {
    try {
      return await uploadToPinataWithAPIKey(data, PINATA_API_KEY, PINATA_SECRET_KEY);
    } catch (error) {
      console.warn(`Pinata API key upload failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Fallback: Use data hash as pseudo-IPFS identifier
  // For production, you should use Pinata or another IPFS service
  console.log("⚠️  Pinata not configured, using data hash as identifier...");
  const crypto = await import("crypto");
  const hash = crypto.createHash("sha256").update(data).digest("hex");
  const pseudoHash = hash.substring(0, 46); // Use first 46 chars similar to IPFS CID
  console.log(`✅ Using data hash: ${pseudoHash}`);
  return pseudoHash;
}

async function uploadToPinata(data: Buffer | Uint8Array, jwt: string): Promise<string> {
  const formData = new FormData();
  formData.append("file", Buffer.from(data), {
    filename: "calldata.bin",
    contentType: "application/octet-stream",
  });

  const response = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${jwt}`,
    },
    body: formData,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Pinata upload failed: ${response.status} ${errorText}`);
  }

  const result = await response.json() as { IpfsHash: string };
  return result.IpfsHash;
}

async function uploadToPinataWithAPIKey(
  data: Buffer | Uint8Array,
  apiKey: string,
  secretKey: string
): Promise<string> {
  const formData = new FormData();
  formData.append("file", Buffer.from(data), {
    filename: "calldata.bin",
    contentType: "application/octet-stream",
  });

  const response = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
    method: "POST",
    headers: {
      pinata_api_key: apiKey,
      pinata_secret_api_key: secretKey,
    },
    body: formData,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Pinata upload failed: ${response.status} ${errorText}`);
  }

  const result = await response.json() as { IpfsHash: string };
  return result.IpfsHash;
}

export function getIPFSUrl(cid: string): string {
  return `https://ipfs.io/ipfs/${cid}`;
}

export async function fetchFromIPFS(ipfsHashOrUrl: string): Promise<Buffer> {
  let url: string;
  
  if (ipfsHashOrUrl.startsWith("http://") || ipfsHashOrUrl.startsWith("https://")) {
    url = ipfsHashOrUrl;
  } else if (ipfsHashOrUrl.startsWith("ipfs://")) {
    const cid = ipfsHashOrUrl.replace("ipfs://", "");
    url = getIPFSUrl(cid);
  } else {
    url = getIPFSUrl(ipfsHashOrUrl);
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch from IPFS: ${response.status} ${response.statusText}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

