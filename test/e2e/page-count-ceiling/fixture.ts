import "reflect-metadata";

import type { ColumnOptions, FindOptionsWhere, PrimaryColumnOptions, Relation, Repository, ValueTransformer } from "typeorm";

import type { IApiBaseEntity, IApiGetListResponseResult, TApiFunctionGetListProperties, TApiSubscriberFunctionAfterGetListContext, TApiSubscriberFunctionBeforeGetListContext, TApiSubscriberRouteAfterGetListContext } from "../../../src/index";

import { Inject, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Type } from "class-transformer";
import { IsInt, Min } from "class-validator";
import { ChildEntity, Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, TableInheritance } from "typeorm";

import { ApiController, ApiControllerObservable, ApiFunctionSubscriber, ApiFunctionSubscriberBase, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiServiceObservable, ApiRouteSubscriber, ApiRouteSubscriberBase, EApiControllerGetListQueryUnlistedFields, EApiControllerRequestTarget, EApiDtoType, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType, EFilterOperation } from "../../../src/index";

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

/** Rows of the two children of the inherited table: one child alone passes the ceiling. */
export const CEILING_DOCUMENT_ROWS: { readonly memo: number; readonly note: number } = { memo: 40, note: 10_001 };

export const CEILING_TABLES: { readonly document: string; readonly item: string; readonly ledger: string; readonly owner: string; readonly tag: string } = { document: "e2e_ceiling_documents", item: "e2e_ceiling_items", ledger: "e2e_ceiling_ledgers", owner: "e2e_ceiling_owners", tag: "e2e_ceiling_tags" };

export interface ICeilingFixture {
	controllers: Array<new () => unknown>;
	entities: Array<new () => object>;
	itemService: new () => ApiServiceBase<IApiBaseEntity>;
	ledgerService: new () => ApiServiceBase<IApiBaseEntity>;
	providers: Array<new () => object>;
	/** What the subscribers of the item and ledger lists do; nothing when empty. */
	scope: {
		/** Replaces the result of the item service read, as an AFTER function subscriber does. */
		afterFunction?: (result: IApiGetListResponseResult<IApiBaseEntity>) => Promise<object | undefined>;
		/** Replaces the response of the item route, as an AFTER route subscriber does. */
		afterRoute?: (result: IApiGetListResponseResult<IApiBaseEntity>) => Promise<object | undefined>;
		/** Whether the BEFORE subscriber of the item service returns its options frozen. */
		isFrozen?: boolean;
		/** Condition added to every list read, as an authorization scope does. */
		where?: FindOptionsWhere<IApiBaseEntity>;
	};
}

/** Stores a number as cents and refuses anything else, so an operand transformed twice misses its rows or fails the read. */
const CENTS: ValueTransformer = {
	from: (value: number): number => value / 100,
	to: (value: unknown): number => {
		if (typeof value !== "number" || value >= 100) {
			throw new TypeError(`Not a price: ${String(value)}`);
		}

		return value * 100;
	},
};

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
 * @param {Pick<ColumnOptions, "precision" | "type">} instant - Column type of the temporal primary key
 * @returns {ICeilingFixture} The classes to register
 */
export const createCeilingFixture = (prefix: string, instant: Pick<ColumnOptions, "precision" | "type">): ICeilingFixture => {
	const scope: ICeilingFixture["scope"] = {};

	@Entity({ name: CEILING_TABLES.owner })
	class CeilingOwnerEntity {
		@describeText("id")
		@PrimaryColumn({ length: 32, type: "varchar" })
		public id!: string;

		@Column({ transformer: CENTS, type: "integer" })
		public credit!: number;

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

		@Column({ transformer: CENTS, type: "integer" })
		public price!: number;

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
		@PrimaryColumn(instant as PrimaryColumnOptions)
		public createdAt!: Date;

		@describeText("id")
		@PrimaryColumn({ length: 32, type: "varchar" })
		public id!: string;

		@ApiPropertyDescribe({ description: "owner", type: EApiPropertyDescribeType.RELATION })
		@JoinColumn({ name: "ownerId" })
		@ManyToOne(() => CeilingOwnerEntity, { eager: true, nullable: true })
		public owner?: Relation<CeilingOwnerEntity>;

		@Column({ transformer: CENTS, type: "integer" })
		public price!: number;
	}

	@Entity({ name: CEILING_TABLES.document })
	@TableInheritance({ column: { length: 32, name: "kind", type: "varchar" } })
	class CeilingDocumentEntity {
		@describeText("id")
		@PrimaryColumn({ length: 32, type: "varchar" })
		public id!: string;

		@Column({ length: 32, type: "varchar" })
		@describeText("kind")
		public kind!: string;
	}

	@ChildEntity("note")
	class CeilingNoteEntity extends CeilingDocumentEntity {}

	@ChildEntity("memo")
	class CeilingMemoEntity extends CeilingDocumentEntity {}

	const entities: Array<new () => object> = [CeilingOwnerEntity, CeilingItemEntity, CeilingTagEntity, CeilingLedgerEntity, CeilingDocumentEntity, CeilingNoteEntity, CeilingMemoEntity];

	for (const entity of entities) {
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
	@ApiServiceObservable()
	@ApiService({ entity: CeilingLedgerEntity })
	class CeilingLedgerService extends ApiServiceBase<CeilingLedgerEntity> {
		@InjectRepository(CeilingLedgerEntity)
		public readonly repository!: Repository<CeilingLedgerEntity>;
	}

	@Injectable()
	@ApiService({ entity: CeilingDocumentEntity })
	class CeilingDocumentService extends ApiServiceBase<CeilingDocumentEntity> {
		@InjectRepository(CeilingDocumentEntity)
		public readonly repository!: Repository<CeilingDocumentEntity>;
	}

	@Injectable()
	@ApiService({ entity: CeilingMemoEntity })
	class CeilingMemoService extends ApiServiceBase<CeilingMemoEntity> {
		@InjectRepository(CeilingMemoEntity)
		public readonly repository!: Repository<CeilingMemoEntity>;
	}

	@Injectable()
	@ApiFunctionSubscriber({ entity: CeilingItemEntity })
	class CeilingItemSubscriber extends ApiFunctionSubscriberBase<CeilingItemEntity> {
		public async onAfterGetList(context: TApiSubscriberFunctionAfterGetListContext<CeilingItemEntity>): Promise<IApiGetListResponseResult<CeilingItemEntity> | undefined> {
			return (await scope.afterFunction?.(context.result as never)) as IApiGetListResponseResult<CeilingItemEntity> | undefined;
		}

		public async onBeforeGetList(context: TApiSubscriberFunctionBeforeGetListContext<CeilingItemEntity>): Promise<TApiFunctionGetListProperties<CeilingItemEntity> | undefined> {
			if (scope.isFrozen) {
				return Object.freeze({ ...context.result });
			}

			return scope.where ? { ...context.result, where: { ...(context.result.where as FindOptionsWhere<CeilingItemEntity>), ...(scope.where as FindOptionsWhere<CeilingItemEntity>) } } : undefined;
		}
	}

	@Injectable()
	@ApiFunctionSubscriber({ entity: CeilingLedgerEntity })
	class CeilingLedgerSubscriber extends ApiFunctionSubscriberBase<CeilingLedgerEntity> {
		public async onBeforeGetList(context: TApiSubscriberFunctionBeforeGetListContext<CeilingLedgerEntity>): Promise<TApiFunctionGetListProperties<CeilingLedgerEntity> | undefined> {
			return scope.where ? { ...context.result, where: { ...(context.result.where as FindOptionsWhere<CeilingLedgerEntity>), ...(scope.where as FindOptionsWhere<CeilingLedgerEntity>) } } : undefined;
		}
	}

	@Injectable()
	@ApiRouteSubscriber({ entity: CeilingItemEntity })
	class CeilingItemRouteSubscriber extends ApiRouteSubscriberBase<CeilingItemEntity> {
		public async onAfterGetList(context: TApiSubscriberRouteAfterGetListContext<CeilingItemEntity>): Promise<IApiGetListResponseResult<CeilingItemEntity> | undefined> {
			return (await scope.afterRoute?.(context.result as never)) as IApiGetListResponseResult<CeilingItemEntity> | undefined;
		}
	}

	@ApiControllerObservable()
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

	@ApiController<CeilingItemEntity>({
		entity: CeilingItemEntity,
		name: `${prefix}CeilingOwnedItems`,
		path: "owned-items",
		routes: {
			...DISABLED_ROUTES,
			[EApiRouteType.GET_LIST]: {
				request: {
					[EApiControllerRequestTarget.QUERY]: {
						filter: {
							fields: { "owner.id": { allowedOperations: [EFilterOperation.EQ], isEnabled: true, relationConditions: [{ field: "region", operator: EFilterOperation.EQ, value: "south" }] } },
							unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT,
						},
					},
				},
			},
		},
	} as never)
	class CeilingOwnedItemController {
		@Inject(CeilingItemService)
		public readonly service!: CeilingItemService;
	}

	@ApiController<CeilingDocumentEntity>({ entity: CeilingDocumentEntity, name: `${prefix}CeilingDocuments`, path: "documents", routes: DISABLED_ROUTES })
	class CeilingDocumentController {
		@Inject(CeilingDocumentService)
		public readonly service!: CeilingDocumentService;
	}

	@ApiController<CeilingMemoEntity>({ entity: CeilingMemoEntity, name: `${prefix}CeilingMemos`, path: "memos", routes: DISABLED_ROUTES })
	class CeilingMemoController {
		@Inject(CeilingMemoService)
		public readonly service!: CeilingMemoService;
	}

	return {
		controllers: [CeilingItemController, CeilingManualItemController, CeilingOwnedItemController, CeilingLedgerController, CeilingDocumentController, CeilingMemoController],
		entities,
		itemService: CeilingItemService as unknown as ICeilingFixture["itemService"],
		ledgerService: CeilingLedgerService as unknown as ICeilingFixture["ledgerService"],
		providers: [CeilingItemService, CeilingLedgerService, CeilingDocumentService, CeilingMemoService, CeilingItemSubscriber, CeilingLedgerSubscriber, CeilingItemRouteSubscriber],
		scope,
	};
};
