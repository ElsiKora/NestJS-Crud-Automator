import type { Type } from "@nestjs/common";

import { Inject } from "@nestjs/common";

import { ApiController, EApiControllerRelationReferenceShape, EApiRouteType } from "../../../src/index";

import { E2eJoinReferenceRowEntity } from "./entity";
import { E2eJoinReferenceRowService } from "./service";

const DISABLED = { generation: { isEnabled: false } } as const;

export interface IE2eJoinReferenceCase {
	key: string;
	path: string;
	relation: "image" | "pair" | "target";
	shape: EApiControllerRelationReferenceShape;
}

export const E2E_JOIN_REFERENCE_CASES: ReadonlyArray<IE2eJoinReferenceCase> = [
	{ key: "id", path: "join-reference-target-id", relation: "target", shape: EApiControllerRelationReferenceShape.OBJECT },
	{ key: "id", path: "join-reference-target-id-scalar", relation: "target", shape: EApiControllerRelationReferenceShape.SCALAR },
	{ key: "code", path: "join-reference-target-code", relation: "target", shape: EApiControllerRelationReferenceShape.OBJECT },
	// The pair is keyed by (code, region), so its reference is both columns, read from both join columns.
	{ key: "id", path: "join-reference-pair-key", relation: "pair", shape: EApiControllerRelationReferenceShape.OBJECT },
	{ key: "id", path: "join-reference-image-id", relation: "image", shape: EApiControllerRelationReferenceShape.OBJECT },
];

export const E2E_JOIN_REFERENCE_CONTROLLERS: ReadonlyArray<Type<unknown>> = E2E_JOIN_REFERENCE_CASES.map(({ key, path, relation, shape }: IE2eJoinReferenceCase, index: number): Type<unknown> => {
	const name: string = `E2eJoinReference${String(index)}Controller`;
	const relations: object = { response: { load: { include: { [relation]: true } }, reference: { key, shape } } };
	const controller: Type<{ service: E2eJoinReferenceRowService }> = {
		[name]: class {
			public readonly service!: E2eJoinReferenceRowService;
		},
	}[name] as Type<{ service: E2eJoinReferenceRowService }>;

	Inject(E2eJoinReferenceRowService)(controller.prototype as object, "service");
	ApiController<E2eJoinReferenceRowEntity>({
		entity: E2eJoinReferenceRowEntity,
		name,
		path,
		routes: {
			[EApiRouteType.CREATE]: DISABLED,
			[EApiRouteType.DELETE]: DISABLED,
			[EApiRouteType.GET]: { relations },
			[EApiRouteType.GET_LIST]: { relations },
			[EApiRouteType.PARTIAL_UPDATE]: DISABLED,
			[EApiRouteType.UPDATE]: DISABLED,
		},
	} as never)(controller);

	return controller;
});
