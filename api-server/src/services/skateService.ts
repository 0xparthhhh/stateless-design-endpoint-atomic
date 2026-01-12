import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import bs58 from "bs58";

/**
 * Skate AMM Service
 * Fetches swap quotes and instructions from Skate Chain API
 */

const SKATE_API_BASE_URL = "https://api.amm.skatechain.org";
const SKATE_SOLANA_CHAIN_ID = 901;

// Token Mints on Solana (from user request)
export const TOKENS = {
    USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
};

interface SkateSwapInstruction {
    programId: string;
    keys: Array<{
        pubkey: string;
        isSigner: boolean;
        isWritable: boolean;
    }>;
    data: string; // base58 encoded
}

interface SkateApiResponse {
    success: boolean;
    message?: string;
    data?: {
        swapInstructions?: SkateSwapInstruction[];
        [key: string]: any;
    }
}

export class SkateService {
    /**
     * Get swap instructions for USDT -> USDC on Solana
     * Used to bridge/swap funds before Action Box execution
     */
    static async getSwapQuote(
        user: string,
        recipient: string,
        amount: string,
        slippageLimit: number = 0.99
    ): Promise<TransactionInstruction[]> {
        const params = new URLSearchParams({
            chainId: SKATE_SOLANA_CHAIN_ID.toString(),
            tokenA: TOKENS.USDT,
            tokenB: TOKENS.USDC,
            amount: amount,
            user: user,
            recipient: recipient,
            slippageLimit: slippageLimit.toString()
        });

        const url = `${SKATE_API_BASE_URL}/quote/swap?${params.toString()}`;
        console.log(`🔌 Fetching Skate Swap Quote: ${url}`);

        try {
            const response = await fetch(url);
            if (!response.ok) {
                throw new Error(`Skate API error: ${response.statusText}`);
            }

            const json = await response.json() as SkateApiResponse;

            if (!json.success || !json.data?.swapInstructions) {
                console.error("❌ Skate API failed:", json.message);
                throw new Error(json.message || "Failed to get swap quote");
            }

            // Decode instructions
            return json.data.swapInstructions.map(ix => ({
                programId: new PublicKey(ix.programId),
                keys: ix.keys.map(key => ({
                    pubkey: new PublicKey(key.pubkey),
                    isSigner: key.isSigner,
                    isWritable: key.isWritable
                })),
                data: Buffer.from(bs58.decode(ix.data))
            }));

        } catch (error) {
            console.error("❌ Failed to fetch Skate swap quote:", error);
            throw error;
        }
    }
}
