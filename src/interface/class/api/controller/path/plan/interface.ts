import type { IApiControllerPathPlanParameter } from "./parameter.interface";

export interface IApiControllerPathPlan {
	controllerName: string;
	/** Whether the row route path is the entity's primary key in declaration order, so the generic PARAMETERS DTO describes it. */
	isDefaultRowPath: boolean;
	/** Whether the path addresses every primary key column, so no route has to resolve the rest of the key at request time. */
	isKeyCovered: boolean;
	/** Whether rowPath was declared on the controller. */
	isRowPathDeclared: boolean;
	primaryFields: ReadonlyArray<string>;
	/** Path fields of a composite key whose column keeps finer values than a millisecond, so their path value matches the millisecond `[t, t + 1 ms)` it names. */
	rangeFields: ReadonlyArray<string>;
	rowParameters: ReadonlyArray<IApiControllerPathPlanParameter>;
	/** The controller path parameters and the entity fields they bind, in path order. */
	scopeParameters: ReadonlyArray<IApiControllerPathPlanParameter>;
	signature: string;
}
