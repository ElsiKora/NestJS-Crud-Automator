import type { EApiFunctionTransactionMode } from "@enum/decorator/api";

export type TApiServiceFunctionProperties = {
	generation?: {
		isEnabled?: true;
	};
	transaction: {
		mode: EApiFunctionTransactionMode;
	};
};
