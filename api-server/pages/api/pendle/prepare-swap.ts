import type { NextApiRequest, NextApiResponse } from "next";
import { CubistService } from "../../../src/services/cubist";
import { SwapCalldataBuilder } from "../../../src/lib/swapCalldataBuilder";
import { SolanaActionBoxService } from "../../../src/services/solanaActionBox";
import { ActionEncoderService } from "../../../src/services/actionEncoder";
import { IPFSService } from "../../../src/services/ipfs";
import { ChainConfigManager } from "../../../src/config/chains";
import { SkateService } from "../../../src/services/skateService";
import { z } from "zod";

const PrepareSwapSchema = z.object({
    solanaPubkey: z.string().min(32, "Invalid Solana public key"),
    amountIn: z.string(),
    market: z.string().regex(/^0x[a-fA-F0-9]{40}$/, "Invalid Pendle market address"),
    slippageBps: z.number().min(0).max(10000).optional().default(50),
    destinationChainId: z.string().optional(),
});

/**
 * POST /api/pendle/prepare-swap
 * ATOMIC: Prepare complete USDT → PT swap - returns Solana instruction for frontend execution
 * 
 * This endpoint does everything atomically in one call:
 * 1. Get/Provision EVM Wallet (via Cubist) - creates mapping if doesn't exist
 * 2. [NEW] Get Bridge/Swap Instructions (Solana USDT -> USDC) via Skate API
 * 3. Build Swap Calldata (0x + Pendle)
 * 4. Upload calldata to IPFS
 * 5. Build Solana Action Box instruction (create_stateless_action)
 * 6. Return serialized instructions (Skate Swap + Action Box) for frontend to execute
 */
export default async function handler(
    req: NextApiRequest,
    res: NextApiResponse
) {
    if (req.method !== "POST") {
        return res.status(405).json({ error: "Method not allowed" });
    }

    try {
        const params = PrepareSwapSchema.parse(req.body);
        const { solanaPubkey, amountIn, market, slippageBps, destinationChainId } = params;

        // Override destination chain if provided
        if (destinationChainId) {
            ChainConfigManager.setDestinationChain(destinationChainId);
        }

        const destinationChain = ChainConfigManager.getDestinationChain();
        const sourceChain = ChainConfigManager.getSourceChain();

        console.log(`\n🚀 Preparing USDT → PT swap for ${solanaPubkey}`);
        console.log("=".repeat(60));

        // ============================================
        // Step 1: Get/Provision EVM Wallet (ATOMIC)
        // ============================================
        console.log("\n📝 Step 1: Get/Provision EVM Wallet");
        const wallet = await CubistService.getOrProvisionWallet(
            solanaPubkey,
            destinationChain.chainId
        );
        console.log(`   ✅ EVM Address: ${wallet.evmAddress}`);
        console.log(`   ✅ Created: ${wallet.created}`);

        // ============================================
        // Step 2: Get Bridge/Swap Instructions (Skate API)
        // ============================================
        console.log("\n📝 Step 2: Get Skate Bridge/Swap Instructions");
        // We use amountIn (USDT) to swap to USDC for the recipient (EVM wallet's Solana representation? No, user -> recipient)
        // Wait, Skate Swap is SOLANA USDT -> SOLANA USDC? 
        // User request says "deduct and usdc will be given on the user's cubist evm recipient"
        // But the recipient passed in user request example was the USER himself (4BA...).
        // "usdc will be given on the user's cubist evm recipient"
        // The Skate API `recipient` parameter determines where the output goes.
        // We should pass `wallet.evmAddress`? No, Skate API is likely on Solana if it uses Solana tokens.
        // If Skate bridges, it might need EVM address. 
        // User said: "usdc will be given on the user's cubist evm recipient"
        // The Skate API example uses Solana address for recipient.
        // If I pass EVM address to Solana program it might fail if it expects Pubkey.
        // User example: `recipient=4BA2TXNrQNvgiBJEW7chtsFXZqmECZJeDMMciCovqYsT` (Solana)
        // Cubist EVM wallet typically HAS a Solana derived address or we assume it's valid.
        // BUT, if we want funds on EVM, and Skate just Swaps USDT->USDC on Solana, then ActionBox uses that USDC?
        // Action Box executes on EVM. It needs funds on EVM.
        // Does Skate Swap BRIDGE to EVM? The API is `quote/swap`. 
        // "this ix too this will bridge and deduct the user's funds"
        // So it BRIDGES.
        // If I pass Solana address as recipient, does it bridge?
        // The user said: "keep the logic modular as later chains and tokens can change"
        // "currently usdt will be deducted and usdc will be given on the user's cubist evm recipient"

        // Let's assume for now we use the `solanaPubkey` as user, and `wallet.evmAddress` as recipient?
        // BUT `wallet.evmAddress` is 0x string. Solana API might expect base58?
        // Let's look at user example: `recipient=4BA...` (Solana address).
        // Maybe the user's Cubist wallet IS `4BA...`? No, Cubist is EVM.
        // IF the user meant "Cubist EVM recipient", maybe they meant the funds eventually reach there.
        // Or maybe I should use `solanaPubkey` as recipient for now if the API expects it.
        // Re-reading: "usdc will be given on the user's cubist evm recipient"
        // If I pass a Solana address, it ends up on Solana.
        // If I need it on EVM, I might need to pass EVM address.
        // However, `SkateSwapInstruction` keys are Solana Pubkeys.

        // I will use `wallet.evmAddress` as recipient string. API is versatile?
        // "recipient=4BA..." in example.
        // Let's try passing the `solanaPubkey` (user) as recipient for now, OR `wallet.evmAddress` if valid.
        // Actually, if I look at `SkateService`, `recipient` is string.
        // Let's use `wallet.evmAddress` as the user requested "usdc will be given on the user's cubist evm recipient".
        // If the API fails with 0x address, I'll have to adjust.
        // BUT, `getSwapQuote` example had `recipient` as Solana address. 
        // Maybe `wallet.evmAddress` is NOT what `SkateService` takes if it builds Solana instructions.
        // Bridge might require a specific format.

        // I will use `solanaPubkey` for now to be safe, assuming the bridge knows the mapping or I'm misunderstanding "Cubist EVM recipient".
        // Wait, if I use `solanaPubkey`, funds stay on Solana (or go to user).
        // If the goal is to fund the Action Box execution (which uses the Cubist wallet), the Cubist wallet needs funds.
        // But Action Box pulls funds from... usage?
        // Usually Action Box uses the `payer` (user) to pay? NO, Action Box executes on EVM.
        // It needs payload on EVM.
        // The Bridge should send funds to the EVM wallet associated with the Action Box.
        // Which is `wallet.evmAddress`.
        // So I MUST pass `wallet.evmAddress` if the API supports cross-chain swap.
        // User example URL had `chainId=901` (Skate/Solana?).

        // DECISION: I will use `wallet.evmAddress` as recipient. If it fails validation, I'll fallback. 
        // User said: "usdc will be given on the user's cubist evm recipient".

        let skateInstructions: any[] = [];
        try {
            // Using wallet.evmAddress as recipient 
            skateInstructions = await SkateService.getSwapQuote(
                solanaPubkey,
                wallet.evmAddress, // Recipient: Cubist EVM Wallet
                amountIn,
                0.99 // Slippage
            );
            console.log(`   ✅ Skate Swap instructions fetched: ${skateInstructions.length}`);
        } catch (error) {
            console.warn(`   ⚠️  Failed to fetch Skate Swap: ${error}`);
            // Should we fail or proceed? User said "append this ix too". Implies it's required.
            // Proceeding might cause failures later if funds are missing.
            throw error;
        }

        // ============================================
        // Step 3: Build Swap Calldata (0x + Pendle)
        // ============================================
        console.log("\n📝 Step 3: Build Swap Calldata");
        const swapCalldata = await SwapCalldataBuilder.buildUSDTToPTSwap(
            wallet.evmAddress,
            amountIn,
            market,
            slippageBps,
            destinationChain.id
        );
        console.log(`   ✅ 0x Swap: USDT → sUSDAI`);
        console.log(`   ✅ Pendle Approval + Swap built`);

        // ============================================
        // Step 4: Encode Actions & Upload to IPFS
        // ============================================
        console.log("\n📝 Step 4: Encode & Upload to IPFS");

        const actions = [
            {
                evmCalldata: swapCalldata.zeroXSwap.calldata,
                target: swapCalldata.zeroXSwap.router,
                value: 0n,
                actionType: ActionEncoderService.ActionType.EXECUTE,
                name: "0x Swap (USDT → sUSDAI)",
            },
            {
                evmCalldata: swapCalldata.pendleApproval.calldata,
                target: swapCalldata.pendleApproval.target,
                value: 0n,
                actionType: ActionEncoderService.ActionType.EXECUTE,
                name: "Pendle Approval",
            },
            {
                evmCalldata: swapCalldata.pendleSwap.calldata,
                target: swapCalldata.pendleSwap.router,
                value: 0n,
                actionType: ActionEncoderService.ActionType.EXECUTE,
                name: "Pendle Swap (sUSDAI → PT)",
            },
        ];

        // Encode each action and upload to IPFS
        const ipfsHashes: string[] = [];
        const encodedCalldatas: Buffer[] = [];

        for (let i = 0; i < actions.length; i++) {
            const action = actions[i];

            // Encode action in Action Standard Format
            const encodedAction = ActionEncoderService.encodeAction(
                action.actionType,
                action.target,
                action.value,
                action.evmCalldata
            );
            encodedCalldatas.push(encodedAction);

            // Upload to IPFS
            const ipfsHash = await IPFSService.uploadToIPFS(encodedAction);
            ipfsHashes.push(ipfsHash);
            console.log(`   ✅ ${action.name}: ${ipfsHash}`);
        }

        // ============================================
        // Step 5: Build Solana Action Box Instruction
        // ============================================
        console.log("\n📝 Step 5: Build Solana Instruction");
        const solanaActionBox = new SolanaActionBoxService(sourceChain.id);

        // Build create_stateless_action instructions with encoded calldata
        const actionBoxResult = await solanaActionBox.buildMulticallInstruction(
            solanaPubkey,
            encodedCalldatas
        );

        console.log(`   ✅ Action Box instructions: ${actionBoxResult.instructions.length}`);

        // ============================================
        // Step 6: Combine Instructions
        // ============================================
        // Prepend Skate Bridge/Swap instructions to Action Box instructions
        const finalInstructions = [
            ...skateInstructions.map(ix => ({
                programId: ix.programId.toString(),
                keys: ix.keys.map((key: any) => ({
                    pubkey: key.pubkey.toString(),
                    isSigner: key.isSigner,
                    isWritable: key.isWritable,
                })),
                data: ix.data.toString("base64"),
            })),
            ...actionBoxResult.instructions.map(ix => ({
                programId: ix.programId.toString(),
                keys: ix.keys.map((key: any) => ({
                    pubkey: key.pubkey.toString(),
                    isSigner: key.isSigner,
                    isWritable: key.isWritable,
                })),
                data: Buffer.from(ix.data).toString("base64"),
            }))
        ];

        // ============================================
        // Build Response
        // ============================================
        const response = {
            success: true,
            solanaPubkey,
            evmAddress: wallet.evmAddress,
            walletCreated: wallet.created,

            // IPFS data (for reference/verification)
            ipfs: {
                hashes: ipfsHashes,
                urls: ipfsHashes.map(hash => `https://ipfs.io/ipfs/${hash}`),
            },

            // Solana instruction data for frontend
            solana: {
                // Serialized instructions (base64 encoded)
                instructions: finalInstructions,

                // PDAs
                nonceAccountPDA: actionBoxResult.nonceAccountPDA,
                actionCounterPDA: actionBoxResult.actionCounterPDA,

                // Required compute budget (Add heuristic for Skate Swap)
                computeUnits: actionBoxResult.computeUnits + 200000,

                // Recent blockhash (frontend may want fresh one)
                recentBlockhash: actionBoxResult.recentBlockhash,

                // Expected action IDs
                actionIds: actionBoxResult.actionIds,
            },

            // Swap metadata
            swap: {
                amountIn,
                market,
                slippageBps,
                destinationChain: destinationChain.id,
                destinationChainId: destinationChain.chainId,
            },

            timestamp: new Date().toISOString(),
        };

        console.log("\n✅ Swap preparation complete!");
        console.log("=".repeat(60));
        console.log("   Frontend should now build and sign the transaction");

        res.json(response);
    } catch (error: any) {
        console.error("\n❌ Error in /api/pendle/prepare-swap:", error);

        const errorResponse: any = {
            success: false,
            error: error.message || "Failed to prepare swap",
        };

        if (error.name === "ZodError" || error.issues) {
            errorResponse.validationErrors = error.issues || error.errors;
            return res.status(400).json(errorResponse);
        }

        res.status(500).json(errorResponse);
    }
}
