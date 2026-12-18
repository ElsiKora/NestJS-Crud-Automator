import { describe, expectTypeOf, it } from "vitest";

// @ts-expect-error The path value parser reads column values internally, so the package root does not export them.
import type { IApiControllerParametersColumnValue } from "../../../../src/index";
// @ts-expect-error Custom route rules are built internally, so the package root does not export their options.
import type { IApiControllerParametersCustomRuleOptions } from "../../../../src/index";
// @ts-expect-error Path value rules are built and read internally, so the package root does not export them.
import type { IApiControllerParametersRule } from "../../../../src/index";
// @ts-expect-error The route DTO check keeps its conversion attempts internally, so the package root does not export them.
import type { IApiControllerParametersRouteDtoAttempt } from "../../../../src/index";
// @ts-expect-error The startup check reads exposed names internally, so the package root does not export them.
import type { IApiControllerParametersRouteDtoExposure } from "../../../../src/index";
// @ts-expect-error The startup check reports problems internally, so the package root does not export them.
import type { IApiControllerParametersRouteDtoProblem } from "../../../../src/index";
import type { IApiControllerParametersSource, IApiEntity, IApiEntityColumn, TApiPropertyDescribeProperties } from "../../../../src/index";
// @ts-expect-error The safe integer range check reads its options internally, so the package root does not export them.
import type { INumberIntegerRange } from "../../../../src/index";

describe("path value rule interfaces", () => {
	it("stay out of the package root", () => {
		// An import of a name the package root does not export resolves to any.
		expectTypeOf<IApiControllerParametersColumnValue>().toBeAny();
		expectTypeOf<IApiControllerParametersCustomRuleOptions>().toBeAny();
		expectTypeOf<IApiControllerParametersRouteDtoAttempt>().toBeAny();
		expectTypeOf<IApiControllerParametersRouteDtoExposure>().toBeAny();
		expectTypeOf<IApiControllerParametersRouteDtoProblem>().toBeAny();
		expectTypeOf<IApiControllerParametersRule>().toBeAny();
		expectTypeOf<INumberIntegerRange>().toBeAny();
	});

	it("export the copied source column, the value of API_CONTROLLER_PARAMETERS_SOURCE_METADATA_KEY", () => {
		expectTypeOf<IApiControllerParametersSource>().not.toBeAny();
		expectTypeOf<IApiControllerParametersSource>().toEqualTypeOf<{ column: IApiEntityColumn<unknown>; entityMetadata: IApiEntity<unknown>; metadata: TApiPropertyDescribeProperties }>();
	});
});
