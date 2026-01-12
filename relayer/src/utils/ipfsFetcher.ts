/**
 * Utility for fetching calldata from IPFS
 */

/**
 * Check if calldata is an IPFS URL or temporary storage URL
 */
export function isIPFSURL(calldata: Uint8Array): boolean {
  try {
    const text = new TextDecoder().decode(calldata);
    return text.startsWith('ipfs://') || 
           text.startsWith('temp://') ||
           text.startsWith('https://ipfs.io/ipfs/') || 
           text.startsWith('http://ipfs.io/ipfs/') ||
           text.startsWith('https://0x0.st/') ||
           text.startsWith('http://0x0.st/');
  } catch {
    return false;
  }
}

/**
 * Extract CID from IPFS URL
 */
export function extractCID(calldata: Uint8Array): string | null {
  try {
    const text = new TextDecoder().decode(calldata);
    
    if (text.startsWith('ipfs://')) {
      return text.replace('ipfs://', '');
    }
    
    // Match https://ipfs.io/ipfs/CID or http://ipfs.io/ipfs/CID
    const match = text.match(/https?:\/\/ipfs\.io\/ipfs\/([a-zA-Z0-9]+)/);
    if (match) {
      return match[1];
    }
    
    // Match any gateway URL with CID
    const gatewayMatch = text.match(/https?:\/\/[^/]+\/ipfs\/([a-zA-Z0-9]+)/);
    if (gatewayMatch) {
      return gatewayMatch[1];
    }
    
    return null;
  } catch {
    return null;
  }
}

/**
 * Get IPFS gateway URL from CID
 */
export function getIPFSUrl(cid: string, gateway?: string): string {
  const defaultGateway = gateway || process.env.IPFS_GATEWAY_URL || 'https://ipfs.io/ipfs/';
  // Ensure gateway ends with / if it doesn't already
  const normalizedGateway = defaultGateway.endsWith('/') ? defaultGateway : `${defaultGateway}/`;
  return `${normalizedGateway}${cid}`;
}

/**
 * List of IPFS gateways to try as fallback
 */
const IPFS_GATEWAYS = [
  'https://gateway.pinata.cloud/ipfs/',
  'https://ipfs.io/ipfs/',
  'https://cloudflare-ipfs.com/ipfs/',
  'https://dweb.link/ipfs/',
  'https://ipfs.filebase.io/ipfs/',
];

/**
 * Fetch calldata from IPFS or temporary storage
 */
export async function fetchFromIPFS(calldata: Uint8Array): Promise<Uint8Array> {
  try {
    const text = new TextDecoder().decode(calldata);
    
    // Check if it's temporary storage
    if (text.startsWith('temp://')) {
      const url = text.replace('temp://', '');
      console.log(`Fetching calldata from temporary storage: ${url}`);
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Failed to fetch from temporary storage: ${response.status} ${response.statusText}`);
      }
      const arrayBuffer = await response.arrayBuffer();
      return new Uint8Array(arrayBuffer);
    }
    
    // Check if it's a direct URL (0x0.st or similar)
    if (text.startsWith('https://0x0.st/') || text.startsWith('http://0x0.st/')) {
      console.log(`Fetching calldata from temporary storage: ${text}`);
      const response = await fetch(text);
      if (!response.ok) {
        throw new Error(`Failed to fetch from temporary storage: ${response.status} ${response.statusText}`);
      }
      const arrayBuffer = await response.arrayBuffer();
      return new Uint8Array(arrayBuffer);
    }
    
    // Otherwise, treat as IPFS
    const cid = extractCID(calldata);
    if (!cid) {
      throw new Error('Invalid IPFS URL in calldata');
    }

    // Try multiple IPFS gateways as fallback
    const gatewaysToTry = [
      process.env.IPFS_GATEWAY_URL,
      ...IPFS_GATEWAYS,
    ].filter((g): g is string => Boolean(g));

    let lastError: Error | null = null;
    
    for (let i = 0; i < gatewaysToTry.length; i++) {
      const gateway = gatewaysToTry[i];
      const url = getIPFSUrl(cid, gateway);
      
      try {
        console.log(`Fetching calldata from IPFS gateway ${i + 1}/${gatewaysToTry.length}: ${url}`);
        
        // Add timeout to fetch
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 15000); // 15 second timeout
        
        const response = await fetch(url, { signal: controller.signal });
        clearTimeout(timeoutId);
        
        if (!response.ok) {
          throw new Error(`Gateway returned ${response.status} ${response.statusText}`);
        }

        const arrayBuffer = await response.arrayBuffer();
        console.log(`✅ Successfully fetched from gateway ${i + 1}`);
        return new Uint8Array(arrayBuffer);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        if (i < gatewaysToTry.length - 1) {
          console.warn(`⚠️  Gateway ${i + 1} failed: ${lastError.message}, trying next gateway...`);
        }
      }
    }

    // All gateways failed
    throw new Error(`Failed to fetch from all IPFS gateways. Last error: ${lastError?.message || 'Unknown error'}`);
  } catch (error) {
    throw new Error(`Failed to fetch calldata: ${error instanceof Error ? error.message : String(error)}`);
  }
}

