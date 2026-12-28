import "reflect-metadata";

import type { ColumnType, FindOptionsWhere, Relation, Repository } from "typeorm";

import type { IApiBaseEntity, TApiFunctionGetListProperties, TApiSubscriberFunctionBeforeGetListContext } from "../../../src/index";

import { Inject, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Type } from "class-transformer";
import { IsInt, Min } from "class-validator";
import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryColumn } from "typeorm";

import { ApiController, ApiFunctionSubscriber, ApiFunctionSubscriberBase, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiServiceObservable, EApiDtoType, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType } from "../../../src/index";

const DISABLED_ROUTE = { generation: { isEnabled: false } } as const;
const DISABLED_ROUTES = {
	[EApiRouteType.CREATE]: DISABLED_ROUTE,
	[EApiRouteType.DELETE]: DISABLED_ROUTE,
	[EApiRouteType.GET]: DISABLED_ROUTE,
	[EApiRouteType.PARTIAL_UPDATE]: DISABLED_ROUTE,
	[EApiRouteType.UPDATE]: DISABLED_ROUTE,
} as const;

/** Row counts of the two buckets of every counted table: one ends at the ceiling, the other one row above it. */
export const CEILING_BUCKET_ROWS: { readonly exact: number; readonly over: number } = { exact: 10_000, over: 10_001 };

export const CEILING_TABLES: { readonly item: string; readonly ledger: string; readonly owner: string; readonly tag: string } = { item: "e2e_ceiling_items", ledger: "e2e_ceiling_ledgers", owner: "e2e_ceiling_owners", tag: "e2e_ceiling_tags" };

export interface ICeilingFixture {
	controllers: Array<new () => unknown>;
	entities: Array<new () => object>;
	itemService: new () => ApiServiceBase<IApiBaseEntity>;
	providers: Array<new () => object>;
	/** Condition the item service adds to every list read, as an authorization scope does; undefined adds none. */
	scope: { where?: FindOptionsWhere<IApiBaseEntity> };
}

const describeText = (description: string): PropertyDecorator => ApiPropertyDescribe({ description, exampleValue: "a", format: EApiPropertyStringType.STRING, maxLength: 32, minLength: 1, pattern: "/^.+$/", type: EApiPropertyDescribeType.STRING });

/** A manual QUERY DTO without the page bound of the generated one, so a request reaches the rows beyond the ceiling. */
class CeilingManualQueryDto {
	@IsInt()
	@Min(1)
	@Type(() => Number)
	public limit!: number;

	@IsInt()
	@Min(1)
	@Type(() => Number)
	public page!: number;
}

/**
 * Creates the counted entities with their services and PAGE routes for one database.
 * @param {string} prefix - Name prefix that keeps the generated schema names of the two databases apart
 * @param {ColumnType} instantType - Column type of the temporal primary key
 * @returns {ICeilingFixture} The classes to register
 */
export const createCeilingFixture = (prefix: string, instantType: ColumnType): ICeilingFixture => {
	const scope: ICeilingFixture["scope"] = {};

	@Entity({ name: CEILING_TABLES.owner })
	class CeilingOwnerEntity {
		@describeText("id")
		@PrimaryColumn({ length: 32, type: "varchar" })
		public id!: string;

		@Column({ length: 32, type: "varchar" })
		@describeText("region")
		public region!: string;
	}

	@Entity({ name: CEILING_TABLES.item })
	class CeilingItemEntity {
		@Column({ length: 32, type: "varchar" })
		@describeText("bucket")
		public bucket!: string;

		@describeText("id")
		@PrimaryColumn({ length: 32, type: "varchar" })
		public id!: string;

		@ApiPropertyDescribe({ description: "owner", type: EApiPropertyDescribeType.RELATION })
		@JoinColumn({ name: "ownerId" })
		@ManyToOne(() => CeilingOwnerEntity, { eager: true, nullable: true })
		public owner?: Relation<CeilingOwnerEntity>;

		@OneToMany(() => CeilingTagEntity, (tag: CeilingTagEntity) => tag.item)
		public tags?: Array<Relation<CeilingTagEntity>>;
	}

	@Entity({ name: CEILING_TABLES.tag })
	class CeilingTagEntity {
		@PrimaryColumn({ length: 32, type: "varchar" })
		public id!: string;

		@JoinColumn({ name: "itemId" })
		@ManyToOne(() => CeilingItemEntity, (item: CeilingItemEntity) => item.tags)
		public item!: Relation<CeilingItemEntity>;

		@Column({ length: 32, type: "varchar" })
		public label!: string;
	}

	@Entity({ name: CEILING_TABLES.ledger })
	class CeilingLedgerEntity {
		@Column({ length: 32, type: "varchar" })
		@describeText("bucket")
		public bucket!: string;

		@ApiPropertyDescribe({ format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT, type: EApiPropertyDescribeType.DATE })
		@PrimaryColumn({ type: instantType as "datetime" })
		public createdAt!: Date;

		@describeText("id")
		@PrimaryColumn({ length: 32, type: "varchar" })
		public id!: string;

		@ApiPropertyDescribe({ description: "owner", type: EApiPropertyDescribeType.RELATION })
		@JoinColumn({ name: "ownerId" })
		@ManyToOne(() => CeilingOwnerEntity, { eager: true, nullable: true })
		public owner?: Relation<CeilingOwnerEntity>;
	}

	for (const entity of [CeilingOwnerEntity, CeilingItemEntity, CeilingTagEntity, CeilingLedgerEntity]) {
		Object.defineProperty(entity, "name", { value: `${prefix}${entity.name}` });
	}

	@Injectable()
	@ApiServiceObservable()
	@ApiService({ entity: CeilingItemEntity })
	class CeilingItemService extends ApiServiceBase<CeilingItemEntity> {
		@InjectRepository(CeilingItemEntity)
		public readonly repository!: Repository<CeilingItemEntity>;
	}

	@Injectable()
	@ApiService({ entity: CeilingLedgerEntity })
	class CeilingLedgerService extends ApiServiceBase<CeilingLedgerEntity> {
		@InjectRepository(CeilingLedgerEntity)
		public readonly repository!: Repository<CeilingLedgerEntity>;
	}

	@Injectable()
	@ApiFunctionSubscriber({ entity: CeilingItemEntity })
	class CeilingItemSubscriber extends ApiFunctionSubscriberBase<CeilingItemEntity> {
		public async onBeforeGetList(context: TApiSubscriberFunctionBeforeGetListContext<CeilingItemEntity>): Promise<TApiFunctionGetListProperties<CeilingItemEntity> | undefined> {
			return scope.where ? { ...context.result, where: { ...(context.result.where as FindOptionsWhere<CeilingItemEntity>), ...(scope.where as FindOptionsWhere<CeilingItemEntity>) } } : undefined;
		}
	}

	@ApiController<CeilingItemEntity>({ entity: CeilingItemEntity, name: `${prefix}CeilingItems`, path: "items", routes: DISABLED_ROUTES })
	class CeilingItemController {
		@Inject(CeilingItemService)
		public readonly service!: CeilingItemService;
	}

	@ApiController<CeilingItemEntity>({ entity: CeilingItemEntity, name: `${prefix}CeilingManualItems`, path: "manual-items", routes: { ...DISABLED_ROUTES, [EApiRouteType.GET_LIST]: { dto: { [EApiDtoType.QUERY]: CeilingManualQueryDto } } } })
	class CeilingManualItemController {
		@Inject(CeilingItemService)
		public readonly service!: CeilingItemService;
	}

	@ApiController<CeilingLedgerEntity>({ entity: CeilingLedgerEntity, name: `${prefix}CeilingLedgers`, path: "ledgers", routes: DISABLED_ROUTES })
	class CeilingLedgerController {
		@Inject(CeilingLedgerService)
		public readonly service!: CeilingLedgerService;
	}

	return {
		controllers: [CeilingItemController, CeilingManualItemController, CeilingLedgerController],
		entities: [CeilingOwnerEntity, CeilingItemEntity, CeilingTagEntity, CeilingLedgerEntity],
		itemService: CeilingItemService as unknown as ICeilingFixture["itemService"],
		providers: [CeilingItemService, CeilingLedgerService, CeilingItemSubscriber],
		scope,
	};
};
