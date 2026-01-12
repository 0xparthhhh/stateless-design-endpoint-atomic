/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/action_box.json`.
 */
export type ActionBox = {
  "address": "EubSRsDqV7eTPqGGCYDoD7pbNbANsTkLm1JF3RMpfEQP",
  "metadata": {
    "name": "actionBox",
    "version": "0.1.0",
    "spec": "0.1.0"
  },
  "instructions": [
    {
      "name": "createActionV3",
      "discriminator": [
        250,
        68,
        91,
        223,
        97,
        173,
        241,
        127
      ],
      "accounts": [
        {
          "name": "stateV3",
          "writable": true
        },
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "user",
          "type": "string"
        },
        {
          "name": "kernelAppAddress",
          "type": "string"
        },
        {
          "name": "kernelAppCalldata",
          "type": "string"
        },
        {
          "name": "amounts",
          "type": {
            "array": [
              "u64",
              2
            ]
          }
        },
        {
          "name": "tokens",
          "type": {
            "array": [
              "string",
              2
            ]
          }
        }
      ]
    },
    {
      "name": "createStatelessAction",
      "discriminator": [
        95,
        87,
        89,
        234,
        57,
        210,
        225,
        251
      ],
      "accounts": [
        {
          "name": "nonceAccount",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  116,
                  97,
                  116,
                  101,
                  108,
                  101,
                  115,
                  115,
                  95,
                  110,
                  111,
                  110,
                  99,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "signer"
              }
            ]
          }
        },
        {
          "name": "actionCounter",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  116,
                  97,
                  116,
                  101,
                  108,
                  101,
                  115,
                  115,
                  95,
                  97,
                  99,
                  116,
                  105,
                  111,
                  110,
                  95,
                  99,
                  111,
                  117,
                  110,
                  116,
                  101,
                  114
                ]
              }
            ]
          }
        },
        {
          "name": "signer",
          "writable": true,
          "signer": true
        },
        {
          "name": "instructionSysvar",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "calldata",
          "type": "bytes"
        }
      ]
    },
    {
      "name": "initializeStateless",
      "discriminator": [
        218,
        19,
        120,
        88,
        121,
        7,
        242,
        106
      ],
      "accounts": [
        {
          "name": "actionCounter",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  116,
                  97,
                  116,
                  101,
                  108,
                  101,
                  115,
                  115,
                  95,
                  97,
                  99,
                  116,
                  105,
                  111,
                  110,
                  95,
                  99,
                  111,
                  117,
                  110,
                  116,
                  101,
                  114
                ]
              }
            ]
          }
        },
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "initializeV3",
      "discriminator": [
        134,
        35,
        69,
        121,
        215,
        163,
        135,
        147
      ],
      "accounts": [
        {
          "name": "stateV3",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  116,
                  97,
                  116,
                  101,
                  95,
                  97,
                  99,
                  116,
                  105,
                  111,
                  110,
                  95,
                  98,
                  111,
                  120,
                  95,
                  118,
                  51
                ]
              }
            ]
          }
        },
        {
          "name": "signer",
          "writable": true,
          "signer": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "chainId",
          "type": "u64"
        }
      ]
    },
    {
      "name": "setChainIdV3",
      "discriminator": [
        79,
        87,
        232,
        154,
        103,
        28,
        241,
        85
      ],
      "accounts": [
        {
          "name": "stateV3",
          "writable": true
        },
        {
          "name": "master",
          "writable": true,
          "signer": true
        }
      ],
      "args": [
        {
          "name": "newChainId",
          "type": "u64"
        }
      ]
    },
    {
      "name": "setWhitelistV3",
      "discriminator": [
        64,
        189,
        82,
        179,
        104,
        152,
        9,
        70
      ],
      "accounts": [
        {
          "name": "stateV3",
          "writable": true
        },
        {
          "name": "master",
          "docs": [
            "Must match `state_v3.master`"
          ],
          "signer": true
        }
      ],
      "args": [
        {
          "name": "newWhitelist",
          "type": {
            "vec": "pubkey"
          }
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "nonceAccount",
      "discriminator": [
        110,
        202,
        133,
        201,
        147,
        206,
        238,
        84
      ]
    },
    {
      "name": "stateV3",
      "discriminator": [
        192,
        89,
        169,
        199,
        90,
        17,
        200,
        198
      ]
    },
    {
      "name": "statelessActionCounter",
      "discriminator": [
        217,
        48,
        37,
        209,
        139,
        176,
        134,
        29
      ]
    }
  ],
  "events": [
    {
      "name": "actionCreatedV3",
      "discriminator": [
        136,
        228,
        21,
        31,
        99,
        137,
        1,
        249
      ]
    },
    {
      "name": "statelessActionEvent",
      "discriminator": [
        89,
        42,
        165,
        27,
        102,
        101,
        43,
        224
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "overflow",
      "msg": "Arithmetic overflow occurred."
    },
    {
      "code": 6001,
      "name": "hashingError",
      "msg": "Hashing failed."
    },
    {
      "code": 6002,
      "name": "unauthorized",
      "msg": "You are not authorized to perform this action"
    },
    {
      "code": 6003,
      "name": "notWhitelisted",
      "msg": "Caller is not whitelisted to invoke create_action."
    },
    {
      "code": 6004,
      "name": "invalidEd25519Instruction",
      "msg": "Invalid Ed25519 instruction"
    },
    {
      "code": 6005,
      "name": "invalidEd25519Program",
      "msg": "Invalid Ed25519 program"
    },
    {
      "code": 6006,
      "name": "invalidPublicKey",
      "msg": "Invalid public key"
    },
    {
      "code": 6007,
      "name": "signerMismatch",
      "msg": "Signer mismatch"
    },
    {
      "code": 6008,
      "name": "invalidMessage",
      "msg": "Invalid message format"
    },
    {
      "code": 6009,
      "name": "calldataMismatch",
      "msg": "Calldata mismatch"
    },
    {
      "code": 6010,
      "name": "invalidNonce",
      "msg": "Invalid nonce"
    },
    {
      "code": 6011,
      "name": "nonceOverflow",
      "msg": "Nonce overflow"
    },
    {
      "code": 6012,
      "name": "actionCounterOverflow",
      "msg": "Action counter overflow"
    }
  ],
  "types": [
    {
      "name": "actionCreatedV3",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "master",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "string"
          },
          {
            "name": "kernelAppAddress",
            "type": "string"
          },
          {
            "name": "kernelAppCalldata",
            "type": "string"
          },
          {
            "name": "actionId",
            "type": "string"
          },
          {
            "name": "amounts",
            "type": {
              "array": [
                "u64",
                2
              ]
            }
          },
          {
            "name": "tokens",
            "type": {
              "array": [
                "string",
                2
              ]
            }
          },
          {
            "name": "actionCount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "nonceAccount",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "signer",
            "type": "pubkey"
          },
          {
            "name": "nonce",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "stateV3",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "chainId",
            "type": "u64"
          },
          {
            "name": "master",
            "type": "pubkey"
          },
          {
            "name": "whitelist",
            "type": {
              "vec": "pubkey"
            }
          },
          {
            "name": "globalActionCounter",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "statelessActionCounter",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "count",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "statelessActionEvent",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "actionId",
            "type": "u64"
          },
          {
            "name": "signer",
            "type": "pubkey"
          },
          {
            "name": "calldata",
            "type": "bytes"
          },
          {
            "name": "nonce",
            "type": "u64"
          }
        ]
      }
    }
  ]
};
