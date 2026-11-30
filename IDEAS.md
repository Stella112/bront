# Ideas (out of scope until must-haves are done)

- **Native spending rules under the contract caps (change order 8.5-3, spiked 30 Nov):** make the relayer an abstract account, link a session authenticator with a `SpendingRule` (allowedEvmCalls = the 5 BRONT contracts' selectors, fUSD `erc20/0x9714…` daily limit), and submit via `MsgExecuteEVM`. Gives a second, chain-native layer under MachineWallet's caps. See OPEN_QUESTIONS Q8.
