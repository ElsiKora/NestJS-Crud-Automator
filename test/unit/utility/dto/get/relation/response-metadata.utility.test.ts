import "reflect-metadata";

import type { IApiControllerPropertiesRouteBaseRelationsResponse } from "@interface/decorator/api";
import type { IApiEntity } from "@interface/entity";
import type { Type } from "@nestjs/common";

import { SWAGGER_METADATA_CONSTANT } from "@constant/swagger";
import { ApiPropertyDescribe } from "@decorator/api/property/describe.decorator";
import { EApiControllerRelationReferenceShape, EApiDtoType, EApiPropertyDescribeType, EApiPropertyNumberType, EApiPropertyStringType, EApiRouteType } from "@enum/decorator/api";
import { DtoGenerate } from "@utility/dto/generate/core.utility";
import { GenerateEntityInformation } from "@utility/generate-entity-information.utility";
import { plainToInstance } from "class-transformer";
import { Column, DeleteDateColumn, Entity, Index, JoinColumn, JoinTable, ManyToMany, ManyToOne, OneToOne, PrimaryColumn, PrimaryGeneratedColumn, type Relation, Unique } from "typeorm";
import { describe, expect, it } from "vitest";

const CODE_DESCRIBE = {
	description: "code",
	exampleValue: "code",
	format: EApiPropertyStringType.STRING,
	maxLength: 32,
	minLength: 1,
	pattern: "/^[a-z-]+$/",
	type: EApiPropertyDescribeType.STRING,
} as const;

@Entity("relation_reference_unit_authors")
class RelationReferenceUnitAuthorEntity {
	@PrimaryGeneratedColumn("uuid")
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@Column({ type: "varchar", unique: true })
	@ApiPropertyDescribe(CODE_DESCRIBE)
	public code!: string;

	@Column({ nullable: true, type: "varchar" })
	@ApiPropertyDescribe({ ...CODE_DESCRIBE, description: "nickname", isNullable: true })
	public nickname?: null | string;

	@Column({ nullable: true, type: "varchar" })
	public secret?: null | string;

	@ManyToOne(() => RelationReferenceUnitAuthorEntity, { nullable: true })
	@ApiPropertyDescribe({ description: "mentor", type: EApiPropertyDescribeType.RELATION })
	public mentor?: null | Relation<RelationReferenceUnitAuthorEntity>;
}

@Entity("relation_reference_unit_tags")
class RelationReferenceUnitTagEntity {
	@PrimaryGeneratedColumn("uuid")
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@Column({ type: "varchar" })
	@Index({ unique: true })
	@ApiPropertyDescribe(CODE_DESCRIBE)
	public code!: string;
}

class RelationReferenceUnitReviewDto {
	public id!: string;

	public text!: string;
}

@Entity("relation_reference_unit_profiles")
class RelationReferenceUnitProfileEntity {
	@PrimaryGeneratedColumn("uuid")
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@OneToOne(() => RelationReferenceUnitPostEntity, (post: RelationReferenceUnitPostEntity): RelationReferenceUnitProfileEntity | undefined => post.profile)
	@ApiPropertyDescribe({ description: "post", type: EApiPropertyDescribeType.RELATION })
	public post?: Relation<RelationReferenceUnitPostEntity>;
}

@Entity("relation_reference_unit_posts")
class RelationReferenceUnitPostEntity {
	@PrimaryGeneratedColumn("uuid")
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@ManyToOne(() => RelationReferenceUnitAuthorEntity, { nullable: true })
	@ApiPropertyDescribe({ description: "author", type: EApiPropertyDescribeType.RELATION })
	public author?: null | RelationReferenceUnitAuthorEntity;

	@ManyToOne(() => RelationReferenceUnitAuthorEntity, { nullable: false })
	@ApiPropertyDescribe({ description: "editor", type: EApiPropertyDescribeType.RELATION })
	public editor!: RelationReferenceUnitAuthorEntity;

	@ManyToOne(() => RelationReferenceUnitAuthorEntity, { eager: true })
	@ApiPropertyDescribe({ description: "reviewer", type: EApiPropertyDescribeType.RELATION })
	public reviewer?: null | RelationReferenceUnitAuthorEntity;

	@ManyToOne(() => RelationReferenceUnitAuthorEntity)
	@ApiPropertyDescribe({ description: "reader", type: EApiPropertyDescribeType.RELATION })
	public reader?: null | RelationReferenceUnitAuthorEntity;

	@Column({ type: "varchar" })
	public ownerId!: string;

	@ManyToOne(() => RelationReferenceUnitAuthorEntity)
	@JoinColumn({ name: "ownerId" })
	@ApiPropertyDescribe({ description: "owner", type: EApiPropertyDescribeType.RELATION })
	public owner!: RelationReferenceUnitAuthorEntity;

	@Column({ nullable: true, type: "varchar" })
	public sponsorId?: null | string;

	@ManyToOne(() => RelationReferenceUnitAuthorEntity)
	@JoinColumn({ name: "sponsorId" })
	@ApiPropertyDescribe({ description: "sponsor", type: EApiPropertyDescribeType.RELATION })
	public sponsor?: null | RelationReferenceUnitAuthorEntity;

	@OneToOne(() => RelationReferenceUnitProfileEntity, (profile: RelationReferenceUnitProfileEntity): RelationReferenceUnitPostEntity | undefined => profile.post, { nullable: false })
	@JoinColumn()
	@ApiPropertyDescribe({ description: "profile", type: EApiPropertyDescribeType.RELATION })
	public profile!: Relation<RelationReferenceUnitProfileEntity>;

	@JoinTable({ name: "relation_reference_unit_post_tags" })
	@ManyToMany(() => RelationReferenceUnitTagEntity)
	@ApiPropertyDescribe({ description: "tags", type: EApiPropertyDescribeType.RELATION })
	public tags?: Array<RelationReferenceUnitTagEntity>;

	@JoinTable({ name: "relation_reference_unit_post_reviews" })
	@ManyToMany(() => RelationReferenceUnitTagEntity)
	@ApiPropertyDescribe({ dataType: RelationReferenceUnitReviewDto, description: "reviews", isArray: true, isUniqueItems: false, maxItems: 10, minItems: 0, shouldValidateNested: true, type: EApiPropertyDescribeType.OBJECT })
	public reviews?: Array<RelationReferenceUnitTagEntity>;
}

@Entity("relation_reference_unit_bad_keys")
class RelationReferenceUnitBadKeyEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@ManyToOne(() => RelationReferenceUnitAuthorEntity)
	@ApiPropertyDescribe({ description: "author", type: EApiPropertyDescribeType.RELATION })
	public author?: null | RelationReferenceUnitAuthorEntity;
}

@Entity("relation_reference_unit_integer_targets")
class RelationReferenceUnitIntegerTargetEntity {
	@PrimaryGeneratedColumn()
	@ApiPropertyDescribe({ description: "id", exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 1000, minimum: 1, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER })
	public id!: number;
}

@Entity("relation_reference_unit_text_targets")
class RelationReferenceUnitTextTargetEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(CODE_DESCRIBE)
	public id!: string;
}

@Entity("relation_reference_unit_undescribed_targets")
class RelationReferenceUnitUndescribedTargetEntity {
	@PrimaryGeneratedColumn("uuid")
	public id!: string;
}

@Entity("relation_reference_unit_no_id_targets")
class RelationReferenceUnitNoIdTargetEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(CODE_DESCRIBE)
	public code!: string;
}

@Entity("relation_reference_unit_composite_targets")
class RelationReferenceUnitCompositeTargetEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(CODE_DESCRIBE)
	public code!: string;
}

// A ledger keyed by (id, region) whose code is unique on its own through a class-level constraint.
@Entity("relation_reference_unit_unique_code_targets")
@Unique(["code"])
class RelationReferenceUnitUniqueCodeTargetEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe({ ...CODE_DESCRIBE, description: "region" })
	public region!: string;

	@Column({ type: "varchar" })
	@ApiPropertyDescribe(CODE_DESCRIBE)
	public code!: string;
}

@Entity("relation_reference_unit_soft_targets")
class RelationReferenceUnitSoftTargetEntity {
	@PrimaryGeneratedColumn("uuid")
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@DeleteDateColumn()
	public deletedAt?: Date | null;
}

class RelationReferenceUnitSoftBase {
	@DeleteDateColumn()
	public deletedAt?: Date | null;
}

@Entity("relation_reference_unit_inherited_soft_targets")
class RelationReferenceUnitInheritedSoftTargetEntity extends RelationReferenceUnitSoftBase {
	@PrimaryGeneratedColumn("uuid")
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;
}

@Entity("relation_reference_unit_kinds")
class RelationReferenceUnitKindsEntity {
	@PrimaryGeneratedColumn("uuid")
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@ManyToOne(() => RelationReferenceUnitIntegerTargetEntity)
	@ApiPropertyDescribe({ description: "integer target", type: EApiPropertyDescribeType.RELATION })
	public integerTarget?: null | RelationReferenceUnitIntegerTargetEntity;

	@ManyToOne(() => RelationReferenceUnitTextTargetEntity)
	@ApiPropertyDescribe({ description: "text target", type: EApiPropertyDescribeType.RELATION })
	public textTarget?: null | RelationReferenceUnitTextTargetEntity;

	@ManyToOne(() => RelationReferenceUnitUndescribedTargetEntity)
	@ApiPropertyDescribe({ description: "undescribed target", type: EApiPropertyDescribeType.RELATION })
	public undescribedTarget?: null | RelationReferenceUnitUndescribedTargetEntity;

	@ManyToOne(() => RelationReferenceUnitNoIdTargetEntity)
	@ApiPropertyDescribe({ description: "no id target", type: EApiPropertyDescribeType.RELATION })
	public noIdTarget?: null | RelationReferenceUnitNoIdTargetEntity;

	@ManyToOne(() => RelationReferenceUnitCompositeTargetEntity)
	@JoinColumn([
		{ name: "compositeId", referencedColumnName: "id" },
		{ name: "compositeCode", referencedColumnName: "code" },
	])
	@ApiPropertyDescribe({ description: "composite target", type: EApiPropertyDescribeType.RELATION })
	public compositeTarget?: null | RelationReferenceUnitCompositeTargetEntity;

	@Column({ nullable: true, type: "varchar" })
	public compositeId?: null | string;

	@ManyToOne(() => RelationReferenceUnitUniqueCodeTargetEntity)
	@ApiPropertyDescribe({ description: "unique code target", type: EApiPropertyDescribeType.RELATION })
	public uniqueCodeTarget?: null | RelationReferenceUnitUniqueCodeTargetEntity;

	@Column({ type: "varchar" })
	public compositeCode!: string;

	@ManyToOne(() => RelationReferenceUnitSoftTargetEntity, { nullable: false })
	@ApiPropertyDescribe({ description: "soft target", type: EApiPropertyDescribeType.RELATION })
	public softTarget!: RelationReferenceUnitSoftTargetEntity;

	@ManyToOne(() => RelationReferenceUnitInheritedSoftTargetEntity, { nullable: false })
	@ApiPropertyDescribe({ description: "inherited soft target", type: EApiPropertyDescribeType.RELATION })
	public inheritedSoftTarget!: RelationReferenceUnitInheritedSoftTargetEntity;

	@ManyToMany(() => RelationReferenceUnitSoftTargetEntity)
	@JoinTable({ name: "relation_reference_unit_kind_soft_targets" })
	@ApiPropertyDescribe({ description: "soft targets", type: EApiPropertyDescribeType.RELATION })
	public softTargets?: Array<RelationReferenceUnitSoftTargetEntity>;

	@ManyToOne(() => RelationReferenceUnitAuthorEntity, { lazy: true })
	@ApiPropertyDescribe({ description: "lazy target", type: EApiPropertyDescribeType.RELATION })
	public lazyTarget?: Promise<null | RelationReferenceUnitAuthorEntity>;
}

@Entity("relation_reference_unit_eager_composite_targets")
class RelationReferenceUnitEagerCompositeTargetEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe({ ...CODE_DESCRIBE, description: "region" })
	public region!: string;

	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(CODE_DESCRIBE)
	public code!: string;
}

@Entity("relation_reference_unit_eager")
class RelationReferenceUnitEagerEntity {
	@PrimaryGeneratedColumn("uuid")
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@ManyToOne(() => RelationReferenceUnitEagerCompositeTargetEntity, { eager: true, nullable: false })
	@JoinColumn([
		{ name: "compositeRegion", referencedColumnName: "region" },
		{ name: "compositeCode", referencedColumnName: "code" },
	])
	@ApiPropertyDescribe({ description: "composite target", type: EApiPropertyDescribeType.RELATION })
	public compositeTarget!: RelationReferenceUnitEagerCompositeTargetEntity;

	@ManyToOne(() => RelationReferenceUnitCompositeTargetEntity, { eager: true, nullable: false })
	@JoinColumn([
		{ name: "idCompositeId", referencedColumnName: "id" },
		{ name: "idCompositeCode", referencedColumnName: "code" },
	])
	@ApiPropertyDescribe({ description: "id composite target", type: EApiPropertyDescribeType.RELATION })
	public idCompositeTarget!: RelationReferenceUnitCompositeTargetEntity;

	@ManyToOne(() => RelationReferenceUnitNoIdTargetEntity, { eager: true, nullable: false })
	@ApiPropertyDescribe({ description: "no id target", type: EApiPropertyDescribeType.RELATION })
	public noIdTarget!: RelationReferenceUnitNoIdTargetEntity;

	@ManyToOne(() => RelationReferenceUnitAuthorEntity, { eager: true, nullable: false })
	@ApiPropertyDescribe({ description: "author", type: EApiPropertyDescribeType.RELATION })
	public author!: RelationReferenceUnitAuthorEntity;

	@ManyToOne(() => RelationReferenceUnitUndescribedTargetEntity, { nullable: false })
	@ApiPropertyDescribe({ description: "undescribed target", type: EApiPropertyDescribeType.RELATION })
	public undescribedTarget!: RelationReferenceUnitUndescribedTargetEntity;
}

@Entity("relation_reference_unit_eager_undescribed_targets")
class RelationReferenceUnitEagerUndescribedTargetEntity {
	@PrimaryColumn({ type: "varchar" })
	public code!: string;
}

@Entity("relation_reference_unit_eager_undescribed")
class RelationReferenceUnitEagerUndescribedEntity {
	@PrimaryGeneratedColumn("uuid")
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@ManyToOne(() => RelationReferenceUnitEagerUndescribedTargetEntity, { eager: true, nullable: false })
	@ApiPropertyDescribe({ description: "target", type: EApiPropertyDescribeType.RELATION })
	public target!: RelationReferenceUnitEagerUndescribedTargetEntity;
}

class RelationReferenceUnitEmbeddedKey {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(CODE_DESCRIBE)
	public at!: string;
}

class RelationReferenceUnitEmbeddedOuterKey {
	@Column(() => RelationReferenceUnitEmbeddedKey)
	public inner!: RelationReferenceUnitEmbeddedKey;
}

@Entity("relation_reference_unit_embedded_targets")
class RelationReferenceUnitEmbeddedTargetEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe({ ...CODE_DESCRIBE, description: "id" })
	public id!: string;

	@Column(() => RelationReferenceUnitEmbeddedKey)
	public key!: RelationReferenceUnitEmbeddedKey;
}

@Entity("relation_reference_unit_nested_embedded_targets")
class RelationReferenceUnitNestedEmbeddedTargetEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe({ ...CODE_DESCRIBE, description: "id" })
	public id!: string;

	@Column(() => RelationReferenceUnitEmbeddedOuterKey)
	public outer!: RelationReferenceUnitEmbeddedOuterKey;
}

@Entity("relation_reference_unit_embedded_owners")
class RelationReferenceUnitEmbeddedOwnerEntity {
	@PrimaryGeneratedColumn("uuid")
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@ManyToOne(() => RelationReferenceUnitEmbeddedTargetEntity, { nullable: false })
	@ApiPropertyDescribe({ description: "target", type: EApiPropertyDescribeType.RELATION })
	public target!: RelationReferenceUnitEmbeddedTargetEntity;

	@ManyToOne(() => RelationReferenceUnitNestedEmbeddedTargetEntity, { nullable: false })
	@ApiPropertyDescribe({ description: "nested target", type: EApiPropertyDescribeType.RELATION })
	public nestedTarget!: RelationReferenceUnitNestedEmbeddedTargetEntity;
}

@Entity("relation_reference_unit_embedded_eager_owners")
class RelationReferenceUnitEmbeddedEagerOwnerEntity {
	@PrimaryGeneratedColumn("uuid")
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@ManyToOne(() => RelationReferenceUnitEmbeddedTargetEntity, { eager: true, nullable: false })
	@ApiPropertyDescribe({ description: "target", type: EApiPropertyDescribeType.RELATION })
	public target!: RelationReferenceUnitEmbeddedTargetEntity;
}

interface ISwaggerProperty {
	format?: string;
	isArray?: boolean;
	items?: Record<string, unknown>;
	maxItems?: number;
	minItems?: number;
	nullable?: boolean;
	pattern?: string;
	required?: boolean;
	type?: unknown;
}

const INCLUDE = { author: true, editor: true, reviews: true, tags: true } as const;

/**
 * Builds a response relation config over the shared include.
 * @param {EApiControllerRelationReferenceShape} shape - Reference shape.
 * @param {string} [key] - Reference key.
 * @param {Record<string, unknown>} [include] - Include map.
 * @returns {IApiControllerPropertiesRouteBaseRelationsResponse<RelationReferenceUnitPostEntity>} Response relation config.
 */
const relations = (shape: EApiControllerRelationReferenceShape, key?: string, include: Record<string, unknown> = INCLUDE): IApiControllerPropertiesRouteBaseRelationsResponse<RelationReferenceUnitPostEntity> => ({ load: { include: include as never }, reference: { key, shape } });

const postMetadata: IApiEntity<RelationReferenceUnitPostEntity> = GenerateEntityInformation<RelationReferenceUnitPostEntity>(RelationReferenceUnitPostEntity);

const generate = (method: EApiRouteType, dtoType: EApiDtoType, responseRelations?: IApiControllerPropertiesRouteBaseRelationsResponse<RelationReferenceUnitPostEntity>): Type<unknown> => DtoGenerate(RelationReferenceUnitPostEntity, postMetadata, method, dtoType, "RelationReferenceUnitPost", undefined, undefined, undefined, undefined, undefined, undefined, responseRelations) as Type<unknown>;

const property = (dto: Type<unknown>, name: string): ISwaggerProperty => Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.MODEL_PROPERTIES, dto.prototype as object, name) as ISwaggerProperty;

const kindsMetadata: IApiEntity<RelationReferenceUnitKindsEntity> = GenerateEntityInformation<RelationReferenceUnitKindsEntity>(RelationReferenceUnitKindsEntity);

const generateKinds = (include: Record<string, unknown>, shape: EApiControllerRelationReferenceShape, key: string | undefined, schemaPrefix: string): Type<unknown> => DtoGenerate(RelationReferenceUnitKindsEntity, kindsMetadata, EApiRouteType.GET, EApiDtoType.RESPONSE, schemaPrefix, undefined, undefined, undefined, undefined, undefined, undefined, { load: { include: include as never }, reference: { key, shape } }) as Type<unknown>;

describe("DtoGetRelationResponseMetadata through DtoGenerate", () => {
	describe("projected relations", () => {
		it("describes SCALAR references on id as uuid values and arrays of them", () => {
			const dto: Type<unknown> = generate(EApiRouteType.GET, EApiDtoType.RESPONSE, relations(EApiControllerRelationReferenceShape.SCALAR));

			expect(property(dto, "author")).toMatchObject({ format: "uuid", nullable: true, required: true, type: "string" });
			expect(property(dto, "author").isArray).not.toBe(true);
			expect(property(dto, "tags")).toMatchObject({ format: "uuid", isArray: true, minItems: 0, nullable: false, required: true, type: "string" });
			expect(property(dto, "tags").maxItems).toBeUndefined();
			expect(property(dto, "reviews")).toMatchObject({ format: "uuid", isArray: true, type: "string" });
		});

		it("describes SCALAR references on another key by that key's describe metadata", () => {
			const dto: Type<unknown> = generate(EApiRouteType.GET_LIST, EApiDtoType.RESPONSE, relations(EApiControllerRelationReferenceShape.SCALAR, "code"));
			const item: Type<unknown> = property(dto, "items").type as Type<unknown>;

			expect(property(item, "author")).toMatchObject({ format: "string", nullable: true, pattern: "^[a-z-]+$", required: true, type: "string" });
			expect(property(item, "editor")).toMatchObject({ nullable: false, type: "string" });
			expect(property(item, "tags")).toMatchObject({ isArray: true, minItems: 0, pattern: "^[a-z-]+$", type: "string" });
		});

		it("describes OBJECT references on another key as an object with only that key", () => {
			const dto: Type<unknown> = generate(EApiRouteType.GET, EApiDtoType.RESPONSE, relations(EApiControllerRelationReferenceShape.OBJECT, "code"));
			const author: Type<unknown> = property(dto, "author").type as Type<unknown>;
			const tags: ISwaggerProperty = property(dto, "tags");

			expect(property(dto, "author")).toMatchObject({ nullable: true, required: true });
			expect(property(author, "code")).toMatchObject({ pattern: "^[a-z-]+$", required: true, type: "string" });
			expect(property(author, "id")).toBeUndefined();
			expect(tags).toMatchObject({ isArray: true, minItems: 0 });
			expect(property(tags.type as Type<unknown>, "code")).toBeDefined();
			expect(plainToInstance(dto, { author: { code: "first" }, editor: { code: "second" }, id: "post", tags: [{ code: "tag" }] }, { excludeExtraneousValues: true })).toMatchObject({ author: { code: "first" }, tags: [{ code: "tag" }] });
		});

		it("keeps the id object of OBJECT references on id", () => {
			const dto: Type<unknown> = generate(EApiRouteType.GET, EApiDtoType.RESPONSE, relations(EApiControllerRelationReferenceShape.OBJECT, "id"));

			expect(property(property(dto, "author").type as Type<unknown>, "id")).toMatchObject({ format: "uuid" });
			expect(property(dto, "author")).toMatchObject({ nullable: true, required: true });
			expect(property(dto, "reviews")).toMatchObject({ isArray: true, minItems: 0 });
			expect(property(property(dto, "reviews").type as Type<unknown>, "id")).toBeDefined();
			expect(property(property(dto, "reviews").type as Type<unknown>, "text")).toBeUndefined();
		});
	});

	describe("relations outside the include", () => {
		it("requires eager relations and leaves lazy ones optional", () => {
			const dto: Type<unknown> = generate(EApiRouteType.GET, EApiDtoType.RESPONSE, relations(EApiControllerRelationReferenceShape.SCALAR));

			expect(property(dto, "reviewer")).toMatchObject({ nullable: true, required: true });
			expect(property(property(dto, "reviewer").type as Type<unknown>, "id")).toBeDefined();
			expect(property(dto, "reader")).toMatchObject({ nullable: true, required: false });
		});

		it("does not require a relation whose include value is false unless it is eager", () => {
			const dto: Type<unknown> = generate(EApiRouteType.GET, EApiDtoType.RESPONSE, relations(EApiControllerRelationReferenceShape.SCALAR, "id", { author: false, reviewer: false }));

			expect(property(dto, "author")).toMatchObject({ required: false, type: "string" });
			expect(property(dto, "reviewer")).toMatchObject({ required: true, type: "string" });
		});

		it("describes relations of a route without response relations as optional id objects", () => {
			const dto: Type<unknown> = generate(EApiRouteType.PARTIAL_UPDATE, EApiDtoType.RESPONSE);

			expect(property(dto, "author")).toMatchObject({ nullable: true, required: false });
			expect(property(dto, "tags")).toMatchObject({ isArray: true, nullable: false, required: false });
			expect(property(dto, "reviewer")).toMatchObject({ required: true });
		});
	});

	describe("to-one nullability", () => {
		it("follows the TypeORM column of the relation", () => {
			const dto: Type<unknown> = generate(EApiRouteType.UPDATE, EApiDtoType.RESPONSE);

			expect(property(dto, "author").nullable).toBe(true);
			expect(property(dto, "editor").nullable).toBe(false);
			expect(property(dto, "owner").nullable).toBe(false);
			expect(property(dto, "sponsor").nullable).toBe(true);
			expect(property(dto, "profile").nullable).toBe(false);
		});

		it("makes the inverse side of a one-to-one relation nullable", () => {
			const profileMetadata: IApiEntity<RelationReferenceUnitProfileEntity> = GenerateEntityInformation<RelationReferenceUnitProfileEntity>(RelationReferenceUnitProfileEntity);
			const dto: Type<unknown> = DtoGenerate(RelationReferenceUnitProfileEntity, profileMetadata, EApiRouteType.GET, EApiDtoType.RESPONSE, "RelationReferenceUnitProfile") as Type<unknown>;

			expect(property(dto, "post").nullable).toBe(true);
		});
	});

	describe("caching", () => {
		it("gives two reference shapes on one entity two DTO classes and reuses each", () => {
			const scalar: Type<unknown> = generate(EApiRouteType.CREATE, EApiDtoType.RESPONSE, relations(EApiControllerRelationReferenceShape.SCALAR));
			const object: Type<unknown> = generate(EApiRouteType.CREATE, EApiDtoType.RESPONSE, relations(EApiControllerRelationReferenceShape.OBJECT, "code"));

			expect(scalar).not.toBe(object);
			expect(property(scalar, "author").type).toBe("string");
			expect(property(property(object, "author").type as Type<unknown>, "code")).toBeDefined();
			expect(generate(EApiRouteType.CREATE, EApiDtoType.RESPONSE, relations(EApiControllerRelationReferenceShape.SCALAR))).toBe(scalar);
			expect(generate(EApiRouteType.CREATE, EApiDtoType.RESPONSE, relations(EApiControllerRelationReferenceShape.OBJECT, "code"))).toBe(object);
		});

		it("gives two includes with one reference two DTO classes and reuses each", () => {
			const authorOnly: Type<unknown> = generate(EApiRouteType.PARTIAL_UPDATE, EApiDtoType.RESPONSE, relations(EApiControllerRelationReferenceShape.SCALAR, "code", { author: true }));
			const tagsOnly: Type<unknown> = generate(EApiRouteType.PARTIAL_UPDATE, EApiDtoType.RESPONSE, relations(EApiControllerRelationReferenceShape.SCALAR, "code", { tags: true }));

			expect(authorOnly).not.toBe(tagsOnly);
			expect(property(authorOnly, "author").type).toBe("string");
			expect(property(tagsOnly, "author").type).not.toBe("string");
			expect(generate(EApiRouteType.PARTIAL_UPDATE, EApiDtoType.RESPONSE, relations(EApiControllerRelationReferenceShape.SCALAR, "code", { author: true }))).toBe(authorOnly);
		});

		it("keeps request DTOs independent of the response relations", () => {
			const body: Type<unknown> = generate(EApiRouteType.CREATE, EApiDtoType.BODY);

			expect(generate(EApiRouteType.CREATE, EApiDtoType.BODY, relations(EApiControllerRelationReferenceShape.SCALAR, "code"))).toBe(body);
			expect(property(body, "author")).toMatchObject({ format: "uuid", type: "string" });
		});
	});

	describe("reference key validation", () => {
		const badKeyMetadata: IApiEntity<RelationReferenceUnitBadKeyEntity> = GenerateEntityInformation<RelationReferenceUnitBadKeyEntity>(RelationReferenceUnitBadKeyEntity);

		it.each([
			["secret", "must be described with @ApiPropertyDescribe on RelationReferenceUnitAuthorEntity"],
			["missing", "must be described with @ApiPropertyDescribe on RelationReferenceUnitAuthorEntity"],
			["mentor", "must be a scalar property of RelationReferenceUnitAuthorEntity"],
			["nickname", "must not be nullable on RelationReferenceUnitAuthorEntity"],
		])("rejects the key %s", (key: string, message: string) => {
			expect(() => DtoGenerate(RelationReferenceUnitBadKeyEntity, badKeyMetadata, EApiRouteType.GET, EApiDtoType.RESPONSE, "RelationReferenceUnitBadKey", undefined, undefined, undefined, undefined, undefined, undefined, { load: { include: { author: true } }, reference: { key, shape: EApiControllerRelationReferenceShape.SCALAR } })).toThrow(
				`Response relation reference key "${key}" of RelationReferenceUnitBadKeyEntity.author in the get response DTO of controller prefix "RelationReferenceUnitBadKey" ${message}`,
			);
		});

		it("names the controller and the route of a refused key", () => {
			expect(() => DtoGenerate(RelationReferenceUnitBadKeyEntity, badKeyMetadata, EApiRouteType.GET, EApiDtoType.RESPONSE, "RelationReferenceUnitNamed", undefined, undefined, undefined, undefined, undefined, undefined, { load: { include: { author: true } }, reference: { key: "secret", shape: EApiControllerRelationReferenceShape.OBJECT } })).toThrow(/the get response DTO of controller prefix "RelationReferenceUnitNamed"/);
			expect(() => DtoGenerate(RelationReferenceUnitBadKeyEntity, badKeyMetadata, EApiRouteType.GET, EApiDtoType.RESPONSE, "RelationReferenceUnitNamed", undefined, undefined, undefined, undefined, "ReadOne", undefined, { load: { include: { author: true } }, reference: { key: "secret", shape: EApiControllerRelationReferenceShape.OBJECT } })).toThrow(/the ReadOne response DTO of controller prefix "RelationReferenceUnitNamed"/);
		});

		it("does not check the key of a relation outside the include", () => {
			expect(() => generateKinds({ integerTarget: true }, EApiControllerRelationReferenceShape.OBJECT, "id", "RelationReferenceUnitOutside")).not.toThrow();
		});
	});

	describe("the id reference key", () => {
		it.each([
			[EApiControllerRelationReferenceShape.OBJECT, undefined],
			[EApiControllerRelationReferenceShape.OBJECT, "id"],
			[EApiControllerRelationReferenceShape.SCALAR, undefined],
			[EApiControllerRelationReferenceShape.SCALAR, "id"],
		])("publishes the integer id of the target for %s with key %s", (shape: EApiControllerRelationReferenceShape, key?: string) => {
			const dto: Type<unknown> = generateKinds({ integerTarget: true }, shape, key, `RelationReferenceUnitInteger${shape}${String(key)}`);
			const reference: ISwaggerProperty = property(dto, "integerTarget");
			const value: ISwaggerProperty = shape === EApiControllerRelationReferenceShape.SCALAR ? reference : property(reference.type as Type<unknown>, "id");

			expect(value.type).toBe("integer");
			expect(value.format).not.toBe("uuid");
		});

		it("publishes the text id of the target", () => {
			const dto: Type<unknown> = generateKinds({ textTarget: true }, EApiControllerRelationReferenceShape.SCALAR, "id", "RelationReferenceUnitText");

			expect(property(dto, "textTarget")).toMatchObject({ pattern: "^[a-z-]+$", type: "string" });
			expect(property(dto, "textTarget").format).not.toBe("uuid");
		});

		it("refuses an undescribed id at startup, naming the controller and the route", () => {
			for (const shape of [EApiControllerRelationReferenceShape.OBJECT, EApiControllerRelationReferenceShape.SCALAR]) {
				const generateRefused = (): unknown => generateKinds({ undescribedTarget: true }, shape, undefined, `RelationReferenceUnitRefusedUndescribed${shape}`);

				expect(generateRefused).toThrow("must be described with @ApiPropertyDescribe on RelationReferenceUnitUndescribedTargetEntity");
				expect(generateRefused).toThrow(`the get response DTO of controller prefix "RelationReferenceUnitRefusedUndescribed${shape}"`);
			}
		});

		it.each([undefined, "id"])("publishes the one primary key column of a target with no id column, for key %s", (key?: string) => {
			const object: Type<unknown> = generateKinds({ noIdTarget: true }, EApiControllerRelationReferenceShape.OBJECT, key, `RelationReferenceUnitNoIdObject${String(key)}`);
			const scalar: Type<unknown> = generateKinds({ noIdTarget: true }, EApiControllerRelationReferenceShape.SCALAR, key, `RelationReferenceUnitNoIdScalar${String(key)}`);
			const nested: Type<unknown> = property(object, "noIdTarget").type as Type<unknown>;

			expect(property(nested, "code")).toMatchObject({ pattern: "^[a-z-]+$", required: true, type: "string" });
			expect(property(nested, "id")).toBeUndefined();
			expect(property(scalar, "noIdTarget")).toMatchObject({ pattern: "^[a-z-]+$", type: "string" });
		});

		it.each([undefined, "id"])("publishes every primary key column of a composite target as an OBJECT, each required, for key %s", (key?: string) => {
			const dto: Type<unknown> = generateKinds({ compositeTarget: true }, EApiControllerRelationReferenceShape.OBJECT, key, `RelationReferenceUnitCompositeObject${String(key)}`);
			const nested: Type<unknown> = property(dto, "compositeTarget").type as Type<unknown>;

			expect(property(dto, "compositeTarget")).toMatchObject({ nullable: true, required: true });
			expect(property(nested, "id")).toMatchObject({ format: "uuid", required: true });
			expect(property(nested, "code")).toMatchObject({ pattern: "^[a-z-]+$", required: true });
			expect(plainToInstance(dto, { compositeTarget: { code: "one", id: "c1", name: "dropped" }, id: "kind" }, { excludeExtraneousValues: true })).toMatchObject({ compositeTarget: { code: "one", id: "c1" } });
		});

		it.each([undefined, "id"])("refuses SCALAR on a composite target at startup for key %s, saying to use OBJECT or a unique key", (key?: string) => {
			expect(() => generateKinds({ compositeTarget: true }, EApiControllerRelationReferenceShape.SCALAR, key, `RelationReferenceUnitCompositeScalar${String(key)}`)).toThrow(
				`Response relation RelationReferenceUnitKindsEntity.compositeTarget in the get response DTO of controller prefix "RelationReferenceUnitCompositeScalar${String(key)}" cannot be sent as a SCALAR reference, because the primary key of RelationReferenceUnitCompositeTargetEntity has 2 columns (id, code) and a reference is the primary key. Set relations.response.reference.shape to OBJECT, which sends every primary key column, or set relations.response.reference.key to a unique column of RelationReferenceUnitCompositeTargetEntity`,
			);
		});

		it.each([EApiControllerRelationReferenceShape.OBJECT, EApiControllerRelationReferenceShape.SCALAR])("refuses a %s key that is only part of a composite primary key, saying to drop it or name a unique column", (shape: EApiControllerRelationReferenceShape) => {
			expect(() => generateKinds({ compositeTarget: true }, shape, "code", `RelationReferenceUnitCompositeCode${shape}`)).toThrow(
				`Response relation reference key "code" of RelationReferenceUnitKindsEntity.compositeTarget in the get response DTO of controller prefix "RelationReferenceUnitCompositeCode${shape}" does not identify a row of RelationReferenceUnitCompositeTargetEntity: it is not the single-column primary key of RelationReferenceUnitCompositeTargetEntity and has no single-column unique constraint or index. Remove relations.response.reference.key, so the reference sends the primary key of RelationReferenceUnitCompositeTargetEntity, or name a unique column`,
			);
		});

		it("accepts a key with a single-column unique constraint on a composite target", () => {
			const dto: Type<unknown> = generateKinds({ uniqueCodeTarget: true }, EApiControllerRelationReferenceShape.SCALAR, "code", "RelationReferenceUnitUniqueCode");

			expect(property(dto, "uniqueCodeTarget")).toMatchObject({ pattern: "^[a-z-]+$", type: "string" });
		});
	});

	describe("to-one nullability of a target that can be soft-deleted", () => {
		it.each(["softTarget", "inheritedSoftTarget"])("makes the non-null relation %s nullable", (name: string) => {
			const inside: Type<unknown> = generateKinds({ [name]: true }, EApiControllerRelationReferenceShape.SCALAR, "id", `RelationReferenceUnitSoftIn${name}`);
			const outside: Type<unknown> = generateKinds({}, EApiControllerRelationReferenceShape.SCALAR, "id", `RelationReferenceUnitSoftOut${name}`);

			expect(property(inside, name).nullable).toBe(true);
			expect(property(outside, name).nullable).toBe(true);
		});

		it("never makes a to-many relation nullable", () => {
			const dto: Type<unknown> = generateKinds({ softTargets: true }, EApiControllerRelationReferenceShape.SCALAR, "id", "RelationReferenceUnitSoftMany");

			expect(property(dto, "softTargets").nullable).toBe(false);
		});
	});

	describe("composite join columns", () => {
		it("makes the relation nullable when any join column is nullable", () => {
			const dto: Type<unknown> = generateKinds({}, EApiControllerRelationReferenceShape.SCALAR, "id", "RelationReferenceUnitCompositeJoin");

			expect(property(dto, "compositeTarget").nullable).toBe(true);
		});
	});

	describe("eager relations outside the include", () => {
		const generateEager = (schemaPrefix: string): Type<unknown> => DtoGenerate(RelationReferenceUnitEagerEntity, GenerateEntityInformation<RelationReferenceUnitEagerEntity>(RelationReferenceUnitEagerEntity), EApiRouteType.GET, EApiDtoType.RESPONSE, schemaPrefix) as Type<unknown>;
		const nestedKeys = (dto: Type<unknown>, name: string): Array<string> => {
			const nested: Type<unknown> = property(dto, name).type as unknown as Type<unknown>;

			return (Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.MODEL_PROPERTIES_ARRAY, nested.prototype as object) as Array<string>).map((key: string): string => key.replace(/^:/, "")).toSorted();
		};

		it("describes an eager composite-key target with no id column by every primary key column, each required", () => {
			const dto: Type<unknown> = generateEager("RelationReferenceUnitEagerComposite");
			const nested: Type<unknown> = property(dto, "compositeTarget").type as unknown as Type<unknown>;

			expect(nestedKeys(dto, "compositeTarget")).toEqual(["code", "region"]);
			expect(property(nested, "code").required).toBe(true);
			expect(property(nested, "region").required).toBe(true);
			expect(property(dto, "compositeTarget").required).toBe(true);
		});

		it("describes an eager target with no id column, keyed by another one column, by that column", () => {
			const dto: Type<unknown> = generateEager("RelationReferenceUnitEagerNoId");
			const nested: Type<unknown> = property(dto, "noIdTarget").type as unknown as Type<unknown>;

			expect(nestedKeys(dto, "noIdTarget")).toEqual(["code"]);
			expect(property(nested, "code").type).toBe("string");
		});

		it("keeps the id object of an eager target keyed by id alone and of a relation that is not eager", () => {
			const dto: Type<unknown> = generateEager("RelationReferenceUnitEagerId");

			expect(nestedKeys(dto, "author")).toEqual(["id"]);
			expect(nestedKeys(dto, "undescribedTarget")).toEqual(["id"]);
		});

		it("describes an eager composite-key target that has an id column by every primary key column, each required", () => {
			const dto: Type<unknown> = generateEager("RelationReferenceUnitEagerIdComposite");
			const nested: Type<unknown> = property(dto, "idCompositeTarget").type as unknown as Type<unknown>;

			expect(nestedKeys(dto, "idCompositeTarget")).toEqual(["code", "id"]);
			expect(property(nested, "id").required).toBe(true);
			expect(property(nested, "code").required).toBe(true);
		});

		it("names the column when a primary key column of an eager target is not described", () => {
			expect(() => DtoGenerate(RelationReferenceUnitEagerUndescribedEntity, GenerateEntityInformation<RelationReferenceUnitEagerUndescribedEntity>(RelationReferenceUnitEagerUndescribedEntity), EApiRouteType.GET, EApiDtoType.RESPONSE, "RelationReferenceUnitEagerUndescribed")).toThrow('Response relation reference key "code" of RelationReferenceUnitEagerUndescribedEntity.target in');
		});
	});

	describe("targets with a primary key column inside an embedded entity", () => {
		const embeddedMetadata: IApiEntity<RelationReferenceUnitEmbeddedOwnerEntity> = GenerateEntityInformation<RelationReferenceUnitEmbeddedOwnerEntity>(RelationReferenceUnitEmbeddedOwnerEntity);
		const generateEmbedded = (relation: "nestedTarget" | "target", shape: EApiControllerRelationReferenceShape, key: string | undefined, schemaPrefix: string): unknown => DtoGenerate(RelationReferenceUnitEmbeddedOwnerEntity, embeddedMetadata, EApiRouteType.GET, EApiDtoType.RESPONSE, schemaPrefix, undefined, undefined, undefined, undefined, undefined, undefined, { load: { include: { [relation]: true } }, reference: { key, shape } });

		it.each([
			[EApiControllerRelationReferenceShape.OBJECT, undefined],
			[EApiControllerRelationReferenceShape.SCALAR, undefined],
			[EApiControllerRelationReferenceShape.OBJECT, "id"],
			[EApiControllerRelationReferenceShape.SCALAR, "id"],
		])("refuses an included %s reference with key %s at startup, naming the controller, the route, the relation and the column", (shape: EApiControllerRelationReferenceShape, key: string | undefined) => {
			const generateRefused = (): unknown => generateEmbedded("target", shape, key, `RelationReferenceUnitEmbedded${shape}${String(key)}`);

			expect(generateRefused).toThrow(`Response relation RelationReferenceUnitEmbeddedOwnerEntity.target in the get response DTO of controller prefix "RelationReferenceUnitEmbedded${shape}${String(key)}" cannot be sent as a reference, because primary key column "key.at" of RelationReferenceUnitEmbeddedTargetEntity is inside an embedded entity, and references to a target with an embedded primary key column are not supported`);
			expect(generateRefused).toThrow("or remove target from relations.response.load.include");
		});

		it("finds a primary key column of an embedded entity nested in another", () => {
			expect(() => generateEmbedded("nestedTarget", EApiControllerRelationReferenceShape.OBJECT, undefined, "RelationReferenceUnitNestedEmbedded")).toThrow('primary key column "outer.inner.at" of RelationReferenceUnitNestedEmbeddedTargetEntity is inside an embedded entity');
		});

		it("refuses an eager reference at startup", () => {
			expect(() => DtoGenerate(RelationReferenceUnitEmbeddedEagerOwnerEntity, GenerateEntityInformation<RelationReferenceUnitEmbeddedEagerOwnerEntity>(RelationReferenceUnitEmbeddedEagerOwnerEntity), EApiRouteType.GET, EApiDtoType.RESPONSE, "RelationReferenceUnitEmbeddedEager")).toThrow(
				/RelationReferenceUnitEmbeddedEagerOwnerEntity\.target in the get response DTO of controller prefix "RelationReferenceUnitEmbeddedEager" cannot be sent as a reference, because primary key column "key\.at" .* or make the relation non-eager/,
			);
		});

		it("does not refuse such a relation when the route neither includes it nor loads it eagerly", () => {
			expect(() => DtoGenerate(RelationReferenceUnitEmbeddedOwnerEntity, embeddedMetadata, EApiRouteType.GET, EApiDtoType.RESPONSE, "RelationReferenceUnitEmbeddedOutside")).not.toThrow();
		});
	});

	describe("refused relation config", () => {
		it("names the property when a load has no reference", () => {
			expect(() => DtoGenerate(RelationReferenceUnitKindsEntity, kindsMetadata, EApiRouteType.GET, EApiDtoType.RESPONSE, "RelationReferenceUnitNoReference", undefined, undefined, undefined, undefined, undefined, undefined, { load: { include: { softTarget: true } } } as never)).toThrow(/RelationReferenceUnitKindsEntity\.softTarget .*must set relations\.response\.reference/);
		});

		it.each([EApiControllerRelationReferenceShape.OBJECT, EApiControllerRelationReferenceShape.SCALAR])("refuses a lazy relation in the include for %s", (shape: EApiControllerRelationReferenceShape) => {
			expect(() => generateKinds({ lazyTarget: true }, shape, "id", `RelationReferenceUnitLazy${shape}`)).toThrow(/RelationReferenceUnitKindsEntity\.lazyTarget .*lazy/);
		});

		it("keeps a lazy relation outside the include", () => {
			expect(property(generateKinds({}, EApiControllerRelationReferenceShape.OBJECT, "id", "RelationReferenceUnitLazyOutside"), "lazyTarget")).toBeDefined();
		});
	});
});
