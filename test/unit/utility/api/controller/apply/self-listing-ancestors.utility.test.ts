import "reflect-metadata";

import { ApiMethod } from "@decorator/api/method.decorator";
import { HttpStatus, RequestMethod } from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { ApiControllerApplySelfListingAncestors } from "@utility/api/controller/apply/self-listing-ancestors.utility";
import { RegisterAutoDtoChild } from "@utility/register-auto-dto-child.utility";
import { SWAGGER_TEST_METADATA_CONSTANT } from "@test/unit/fixture";
import { describe, expect, it } from "vitest";

class SelfListingApplyGroupDto {}

class SelfListingApplySubGroupDto extends SelfListingApplyGroupDto {}

RegisterAutoDtoChild(SelfListingApplyGroupDto.prototype, SelfListingApplyGroupDto);

const getExtraModels = (controller: { prototype: object }, methodName: string): Array<unknown> => (Reflect.getMetadata(SWAGGER_TEST_METADATA_CONSTANT.EXTRA_MODELS, Reflect.get(controller.prototype, methodName) as object) ?? []) as Array<unknown>;

const route = (type: new () => unknown): MethodDecorator => ApiMethod<never>({ metadata: { resource: { action: "read", entity: SelfListingApplyGroupDto as never }, response: { status: HttpStatus.OK, type }, route: { method: RequestMethod.GET, path: "read" } } } as never);

describe("ApiControllerApplySelfListingAncestors", () => {
	it("registers the parent a property added after the route decorators reaches, once", () => {
		class LateHolderDto {}

		class LateController {
			@route(LateHolderDto)
			public read(): void {}
		}

		expect(getExtraModels(LateController, "read")).not.toContain(SelfListingApplyGroupDto);

		// As an `ApiPropertyObject` whose entity resolves only after its module has loaded decorates in a microtask.
		ApiProperty({ type: SelfListingApplySubGroupDto })(LateHolderDto.prototype, "group");
		ApiControllerApplySelfListingAncestors(LateController);
		ApiControllerApplySelfListingAncestors(LateController);

		expect(getExtraModels(LateController, "read").filter((model: unknown): boolean => model === SelfListingApplyGroupDto)).toHaveLength(1);
	});

	it("gives an inherited route a method of its own and leaves the declaring class unchanged", () => {
		class InheritedHolderDto {}

		class BaseController {
			@route(InheritedHolderDto)
			public read(): void {}
		}

		class ChildController extends BaseController {}

		ApiProperty({ type: () => SelfListingApplySubGroupDto })(InheritedHolderDto.prototype, "group");
		ApiControllerApplySelfListingAncestors(ChildController);

		expect(Object.getOwnPropertyNames(ChildController.prototype)).toContain("read");
		expect(getExtraModels(ChildController, "read")).toContain(SelfListingApplyGroupDto);
		expect(getExtraModels(BaseController, "read")).not.toContain(SelfListingApplyGroupDto);
	});

	it("changes nothing when the route reaches no self-listing parent", () => {
		class PlainHolderDto {
			@ApiProperty({ type: String })
			public name!: string;
		}

		class PlainController {
			@route(PlainHolderDto)
			public read(): void {}
		}

		const handler: object = PlainController.prototype.read;
		const before: unknown = Reflect.getMetadata(SWAGGER_TEST_METADATA_CONSTANT.EXTRA_MODELS, handler);

		ApiControllerApplySelfListingAncestors(PlainController);

		expect(PlainController.prototype.read).toBe(handler);
		expect(Reflect.getMetadata(SWAGGER_TEST_METADATA_CONSTANT.EXTRA_MODELS, handler)).toBe(before);
	});
});
