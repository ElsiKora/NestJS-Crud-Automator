import { ApiPropertyObject, ApiPropertyString, EApiPropertyStringType } from "../../../src/index";

const KIND = { description: "kind", exampleValue: "condition", format: EApiPropertyStringType.STRING, maxLength: 16, minLength: 1, pattern: "/^.+$/" } as const;

export class E2eRecursionConditionDTO {
	@ApiPropertyString({ ...KIND, entity: E2eRecursionConditionDTO })
	public kind!: string;

	@ApiPropertyString({ ...KIND, description: "field", entity: E2eRecursionConditionDTO, exampleValue: "name" })
	public field!: string;
}

// A condition group nests conditions and other groups, so the class lists itself in `type` and in the discriminator mapping.
export class E2eRecursionGroupDTO {
	@ApiPropertyString({ ...KIND, entity: E2eRecursionGroupDTO, exampleValue: "group" })
	public kind!: string;

	@ApiPropertyObject({
		description: "conditions",
		discriminator: { mapping: { condition: E2eRecursionConditionDTO, group: E2eRecursionGroupDTO }, propertyName: "kind" },
		entity: E2eRecursionGroupDTO,
		isArray: true,
		isUniqueItems: false,
		maxItems: 8,
		minItems: 0,
		shouldValidateNested: true,
		type: [E2eRecursionConditionDTO, E2eRecursionGroupDTO],
	})
	public conditions!: Array<E2eRecursionConditionDTO | E2eRecursionGroupDTO>;
}

// A subclass without decorators of its own inherits the list of its parent, which leaves the parent out.
export class E2eRecursionSubGroupDTO extends E2eRecursionGroupDTO {}

// A response-only tree node lists itself as its single polymorphic variant.
export class E2eRecursionNodeDTO {
	@ApiPropertyString({ ...KIND, entity: E2eRecursionNodeDTO, exampleValue: "node" })
	public kind!: string;

	@ApiPropertyObject({ description: "children", discriminator: { mapping: { node: E2eRecursionNodeDTO }, propertyName: "kind" }, entity: E2eRecursionNodeDTO, isArray: true, isResponse: true, isUniqueItems: false, maxItems: 8, minItems: 0, type: [E2eRecursionNodeDTO] })
	public children!: Array<E2eRecursionNodeDTO>;
}

// Two levels down: a holder nests this DTO, which nests the subclass as its single class.
export class E2eRecursionSubHolderInnerDTO {
	@ApiPropertyObject({ description: "group", entity: E2eRecursionSubHolderInnerDTO, shouldValidateNested: true, type: E2eRecursionSubGroupDTO })
	public group!: E2eRecursionSubGroupDTO;
}

// Reaches the subclass only through properties: nested two levels deep and as an array item.
export class E2eRecursionSubHolderDTO {
	@ApiPropertyObject({ description: "groups", entity: E2eRecursionSubHolderDTO, isArray: true, isUniqueItems: false, maxItems: 8, minItems: 0, shouldValidateNested: true, type: E2eRecursionSubGroupDTO })
	public groups!: Array<E2eRecursionSubGroupDTO>;

	@ApiPropertyObject({ description: "inner", entity: E2eRecursionSubHolderDTO, shouldValidateNested: true, type: E2eRecursionSubHolderInnerDTO })
	public inner!: E2eRecursionSubHolderInnerDTO;
}
