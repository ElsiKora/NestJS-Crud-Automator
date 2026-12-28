import "reflect-metadata";

import type { TApiControllerPropertiesRoute } from "@type/decorator/api/controller";

import { ApiControllerGetListQueryPlanCompiler } from "@class/api/controller/get-list/query";
import { ApiPropertyBoolean } from "@decorator/api/property/boolean.decorator";
import { EApiControllerGetListQueryPaginationMode, EApiControllerRequestTarget, EApiDtoType, EApiRouteType } from "@enum/decorator/api";
import { ApiProperty } from "@nestjs/swagger";
import { Exclude, Expose } from "class-transformer";
import { describe, expect, it } from "vitest";

class TotalExactnessEntity {
	public id!: string;
}

class TotalExactnessController {}

class TotalExactnessMissingDto {
	@Expose()
	public totalCount!: number;
}

class TotalExactnessDocumentedDto {
	@ApiProperty()
	public isTotalCountExact!: boolean;
}

class TotalExactnessAutomatorDto {
	@ApiPropertyBoolean({ description: "exact", entity: { name: "Total" }, isResponse: true })
	public isTotalCountExact!: boolean;
}

class TotalExactnessRenamedDto {
	@Expose({ name: "isExact" })
	public isTotalCountExact!: boolean;
}

class TotalExactnessInheritedDto extends TotalExactnessRenamedDto {}

class TotalExactnessRequestOnlyDto {
	@Expose({ toPlainOnly: true })
	public isTotalCountExact!: boolean;
}

class TotalExactnessExcludedDto {
	@Exclude()
	@Expose()
	public isTotalCountExact!: boolean;
}

class TotalExactnessExcludedChildDto extends TotalExactnessRenamedDto {
	@Exclude({ toPlainOnly: true })
	declare public isTotalCountExact: boolean;
}

class TotalExactnessGroupedDto {
	@Expose({ groups: ["admin"] })
	public isTotalCountExact!: boolean;
}

const assertRoute = (routeConfig: Record<string, unknown>): void => {
	ApiControllerGetListQueryPlanCompiler.assertTotalExactnessPublished(TotalExactnessController, routeConfig as TApiControllerPropertiesRoute<TotalExactnessEntity, EApiRouteType.GET_LIST>);
};

const createMessage = (dto: string): string => `Controller "TotalExactnessController" route "getList": the manual GET_LIST response DTO "${dto}" does not expose "isTotalCountExact", so a client could not tell a total cut at 10000 rows from an exact one. Add an exposed boolean property "isTotalCountExact" to the DTO`;

describe("ApiControllerGetListQueryPlanCompiler total exactness", () => {
	it.each([
		["leaves the field out", TotalExactnessMissingDto],
		["only documents the field, which the serialization drops", TotalExactnessDocumentedDto],
		["exposes the field only where no response is built", TotalExactnessRequestOnlyDto],
		["excludes the field it exposes", TotalExactnessExcludedDto],
		["excludes the field its parent exposes", TotalExactnessExcludedChildDto],
		["exposes the field to a group only", TotalExactnessGroupedDto],
	] as const)("refuses a manual PAGE response that %s", (_label, dto) => {
		expect(() => assertRoute({ dto: { [EApiDtoType.RESPONSE]: dto } })).toThrow(createMessage(dto.name));
	});

	it.each([
		["an Automator response property", TotalExactnessAutomatorDto],
		["a renamed property", TotalExactnessRenamedDto],
		["an inherited property", TotalExactnessInheritedDto],
	] as const)("accepts a manual PAGE response that exposes the field as %s", (_label, dto) => {
		expect(() => assertRoute({ dto: { [EApiDtoType.RESPONSE]: dto } })).not.toThrow();
	});

	it("accepts a documented field when the route sends its response as it is, and still refuses a missing one", () => {
		expect(() => assertRoute({ dto: { [EApiDtoType.RESPONSE]: TotalExactnessDocumentedDto }, response: { serialization: { isEnabled: false } } })).not.toThrow();
		expect(() => assertRoute({ dto: { [EApiDtoType.RESPONSE]: TotalExactnessMissingDto }, response: { serialization: { isEnabled: false } } })).toThrow(createMessage("TotalExactnessMissingDto"));
	});

	it("leaves a generated envelope, a route without a manual response and a CURSOR route alone", () => {
		expect(() => assertRoute({})).not.toThrow();
		expect(() => assertRoute({ dto: { [EApiDtoType.RESPONSE]: { itemType: TotalExactnessMissingDto } } })).not.toThrow();
		expect(() => assertRoute({ dto: { [EApiDtoType.RESPONSE]: TotalExactnessMissingDto }, request: { [EApiControllerRequestTarget.QUERY]: { pagination: { mode: EApiControllerGetListQueryPaginationMode.CURSOR } } } })).not.toThrow();
	});
});
