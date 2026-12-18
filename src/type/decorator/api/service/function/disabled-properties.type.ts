/**
 * Entry of a function that `@ApiService` does not generate. It takes only `generation`, because the service never runs the function.
 */
export type TApiServiceFunctionDisabledProperties = {
	generation: {
		isEnabled: false;
	};
	persistenceMode?: never;
	transaction?: never;
};
