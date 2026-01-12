import type { NextApiRequest, NextApiResponse } from "next";
import { CubistService } from "../../../src/services/cubist";

/**
 * GET /api/wallet/:solanaPubkey
 * Get EVM wallet for a Solana address (creates if doesn't exist) - ATOMIC with mapping
 * 
 * This endpoint:
 * 1. Checks if wallet mapping exists in Cubist KV
 * 2. If not, creates EVM key via CubeSigner CLI
 * 3. Stores mapping atomically via WASM Policy
 * 4. Returns EVM address and key ID
 * 
 * Query params:
 * - chainId (optional): Specific chain ID to query
 */
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    // Handle dynamic route parameter (array or string)
    const solanaPubkeyParam = req.query.solanaPubkey;
    const solanaPubkey = Array.isArray(solanaPubkeyParam)
      ? solanaPubkeyParam[0]
      : solanaPubkeyParam;

    if (!solanaPubkey || typeof solanaPubkey !== "string") {
      return res.status(400).json({
        success: false,
        error: "solanaPubkey is required",
      });
    }

    const chainId = req.query.chainId
      ? parseInt(req.query.chainId as string)
      : undefined;

    // Get or provision wallet (atomic operation)
    const result = await CubistService.getOrProvisionWallet(solanaPubkey, chainId);

    res.json({
      success: true,
      solanaPubkey,
      evmAddress: result.evmAddress,
      keyId: result.keyId,
      chainId: chainId || "all",
      created: result.created,
    });
  } catch (error: any) {
    console.error("Error in /api/wallet/:solanaPubkey:", error);
    res.status(500).json({
      success: false,
      error: error.message || "Internal server error",
    });
  }
}

