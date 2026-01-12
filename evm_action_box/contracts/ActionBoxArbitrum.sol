// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

/**
 * @title ActionBox - Arbitrum
 * @dev Action Box contract for Arbitrum that stores actions and emits events
 * Actions can be relayed to Solana for execution
 */
contract ActionBoxArbitrum {
    struct Action {
        address signer;
        bytes actionData;
        uint256 nonce;
        uint256 timestamp;
        bool executed;
    }

    uint256 public actionCounter;
    mapping(uint256 => Action) public actions;
    mapping(address => uint256) public userNonces;

    event ActionCreated(
        uint256 indexed actionId,
        address indexed signer,
        bytes actionData,
        uint256 nonce,
        uint256 timestamp
    );

    event ActionCreatedWithPermit(
        uint256 indexed actionId,
        address indexed signer,
        bytes ipfsHash,
        bytes permit,
        uint256 nonce,
        uint256 timestamp
    );

    event ActionExecuted(
        uint256 indexed actionId,
        address indexed signer,
        bool success
    );

    /**
     * @dev Create an action
     * @param calldata_ The calldata for the action
     */
    function createAction(bytes calldata calldata_) external returns (uint256) {
        address signer = msg.sender;
        uint256 nonce = userNonces[signer];
        userNonces[signer]++;

        uint256 actionId = actionCounter;
        actionCounter++;

        actions[actionId] = Action({
            signer: signer,
            actionData: calldata_,
            nonce: nonce,
            timestamp: block.timestamp,
            executed: false
        });

        emit ActionCreated(actionId, signer, calldata_, nonce, block.timestamp);

        return actionId;
    }

    /**
     * @dev Create multiple actions in batch
     * @param calldatas Array of calldata for actions
     */
    function createBatchActions(bytes[] calldata calldatas) external returns (uint256[] memory) {
        address signer = msg.sender;
        uint256[] memory actionIds = new uint256[](calldatas.length);

        for (uint256 i = 0; i < calldatas.length; i++) {
            uint256 nonce = userNonces[signer];
            userNonces[signer]++;

            uint256 actionId = actionCounter;
            actionCounter++;

            actions[actionId] = Action({
                signer: signer,
                actionData: calldatas[i],
                nonce: nonce,
                timestamp: block.timestamp,
                executed: false
            });

            emit ActionCreated(actionId, signer, calldatas[i], nonce, block.timestamp);
            actionIds[i] = actionId;
        }

        return actionIds;
    }

    /**
     * @dev Execute an action (only if not already executed)
     * @param actionId The action ID to execute
     */
    function executeAction(uint256 actionId) external returns (bool) {
        Action storage action = actions[actionId];
        require(!action.executed, "Action already executed");
        require(action.signer != address(0), "Action does not exist");

        action.executed = true;

        (bool success, ) = address(this).call(action.actionData);

        emit ActionExecuted(actionId, action.signer, success);

        return success;
    }

    /**
     * @dev Get action details
     * @param actionId The action ID
     * @return signer The signer address
     * @return calldata_ The action calldata
     * @return nonce The action nonce
     * @return timestamp The action timestamp
     * @return executed Whether the action has been executed
     */
    function getAction(uint256 actionId)
        external
        view
        returns (
            address signer,
            bytes memory calldata_,
            uint256 nonce,
            uint256 timestamp,
            bool executed
        )
    {
        Action memory action = actions[actionId];
        return (action.signer, action.actionData, action.nonce, action.timestamp, action.executed);
    }

    /**
     * @dev Get current nonce for a user
     * @param user The user address
     * @return The current nonce
     */
    function getNonce(address user) external view returns (uint256) {
        return userNonces[user];
    }

    /**
     * @dev Create an action with permit/signature (stores IPFS hash)
     * @param ipfsHash The IPFS hash of the encoded calldata
     * @param permit The permit/signature data
     */
    function createActionWithPermit(bytes calldata ipfsHash, bytes calldata permit) external returns (uint256) {
        address signer = msg.sender;
        uint256 nonce = userNonces[signer];
        userNonces[signer]++;

        uint256 actionId = actionCounter;
        actionCounter++;

        actions[actionId] = Action({
            signer: signer,
            actionData: ipfsHash,
            nonce: nonce,
            timestamp: block.timestamp,
            executed: false
        });

        emit ActionCreated(actionId, signer, ipfsHash, nonce, block.timestamp);
        emit ActionCreatedWithPermit(actionId, signer, ipfsHash, permit, nonce, block.timestamp);

        return actionId;
    }
}

