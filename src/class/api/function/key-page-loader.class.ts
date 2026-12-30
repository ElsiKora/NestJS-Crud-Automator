import type { IApiFunctionKeyPageLoaderCountedPage, IApiFunctionKeyPageLoaderExactPage, IApiFunctionKeyPageLoaderKeyPage, IApiFunctionKeyPageLoaderOrder, IApiFunctionKeyPageLoaderRead, IApiFunctionKeyPageLoaderSole, IApiFunctionKeyPageLoaderWalk } from "@interface/class/api/function/key-page-loader";
import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { TTypeOrmJoinAttribute } from "@type/utility/typeorm/join-attribute.type";
import type { DataSource, Driver, EntityMetadata, FindManyOptions, FindOneOptions, FindOperator, ObjectLiteral, QueryRunner, RelationMetadata, SelectQueryBuilder } from "typeorm";

import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";

import { ApiFunctionBoundOperator } from "@class/api/function/bound-operator.class";
import { ApiFunctionCappedCount } from "@class/api/function/capped-count.class";
import { ApiFunctionJoinColumnBound } from "@class/api/function/join-column-bound.class";
import { API_CONTROLLER_CURSOR_EXACT_TIMESTAMP_FORMAT } from "@constant/api-controller-cursor.constant";
import { DATABASE_COLUMN_TYPE_CONSTANT } from "@constant/database-column-type.constant";
import { DATABASE_DRIVER_TYPE_CONSTANT } from "@constant/database-driver-type.constant";
import { DatabaseTypeOrmBindInstant } from "@utility/database/typeorm/bind/instant.utility";
import { DatabaseTypeOrmHydrateUtcDatetime } from "@utility/database/typeorm/hydrate-utc-datetime.utility";
import { DatabaseTypeOrmIsSubMillisecondKey } from "@utility/database/typeorm/is/sub-millisecond-key.utility";
import { DatabaseTypeOrmIsUniqueKeyWhere } from "@utility/database/typeorm/is/unique-key-where.utility";
import { ErrorException } from "@utility/error/exception.utility";
import { LoggerUtility } from "@utility/logger.utility";
import { InstanceChecker, Repository } from "typeorm";

const EXACT_KEY_ALIAS_PREFIX: string = "crud_automator_exact_key";
const KEY_TEXT_ALIAS_PREFIX: string = "crud_automator_key_text";
const KEY_TEXT_LOCAL_TIMESTAMP_FORMAT: string = 'YYYY-MM-DD"T"HH24:MI:SS.US';
const EXACT_VALUE_ALIAS_PREFIX: string = "crud_automator_exact_value";
// to_char writes a year before the common era without a sign, so the selection appends the era and keeps only text of the common era.
const EXACT_VALUE_ERA_FORMAT: string = "BC";
const EXACT_VALUE_COMMON_ERA: string = "AD";
// TypeORM 1 internal: the field of a find operator that holds its operands.
const OPERATOR_VALUE_PROPERTY: string = "_value";
const KEY_PAGE_ALIAS: string = "crud_automator_key_page";
const KEY_PAGE_PARAMETER_PREFIX: string = "crud_automator_page_key";
// A sole read needs to see a second row only to know that there is one.
const SOLE_READ_LIMIT: number = 2;
/**
 * How many keys a joined or ordered locked read on a driver whose row lock refuses a row limit tries before it answers null.
 * Each miss means a concurrent write moved the row out of the read between the key read and the lock, so constant churn could otherwise keep the read looping; null is the outcome a concurrent delete gives too.
 */
const LOCKED_ROW_READ_ATTEMPTS: number = 3;

/**
 * Loads PostgreSQL and CockroachDB pages of entities that have a temporal primary key and joined relations.
 * TypeORM pages such reads in two steps and binds the parsed `Date` keys of the first step into the second one.
 * pg serializes a `Date` through a local offset truncated to whole minutes, so keys in historic zone offsets match no row.
 * The loader reads the page keys as PostgreSQL text and binds that text back, which keeps every instant exact.
 * The key page and the count carry only the joins their filter or their order needs, and inner joins that may drop rows; the statement that loads the rows of the page keeps every join.
 * Other drivers, entities without a temporal primary key and reads without joins or paging keep the repository methods.
 */
export class ApiFunctionKeyPageLoader {
	/**
	 * Rejects relation loads whose separate query would bind temporal values of the loaded entities.
	 * TypeORM loads "query" relations, `@RelationId` properties of to-many relations, and `loadRelationIds` of to-many relations by a query that binds the parsed `Date` values of the loaded entities, which pg serializes through a truncated local offset.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {IApiFunctionKeyPageLoaderRead} read - Relation options of the read as TypeORM find options take them
	 * @param {string} [source] - Configuration that requests the read, named in the error
	 * @throws {Error} When a relation load of the read binds a PostgreSQL date or timestamp column
	 */
	public static assertRelationLoad<E extends ObjectLiteral>(repository: Repository<E>, read: IApiFunctionKeyPageLoaderRead, source?: string): void {
		if (!this.isNodePostgres(repository)) {
			return;
		}

		const context: IApiFunctionKeyPageLoaderWalk = {
			checkedEntities: new Set<EntityMetadata>(),
			isEager: read.loadEagerRelations !== false,
			// TypeORM inherits the data-source strategy for every falsy per-query value.
			// eslint-disable-next-line @elsikora/typescript/prefer-nullish-coalescing
			isQueryStrategy: (read.relationLoadStrategy || repository.manager.dataSource.options.relationLoadStrategy) === "query",
			sourcePrefix: source ? source + ": " : "",
		};

		this.assertRelationIds(repository, repository.metadata, context);
		this.assertLoadedRelationIds(repository, read.loadRelationIds, context.sourcePrefix);
		this.assertRelationTree(repository, repository.metadata, this.createRelationTree(read.relations), "", context);
	}

	/**
	 * Fails when a GET by a millisecond row path would load a relation on a driver that reads the row back by a key a JavaScript `Date` holds.
	 * Such a driver binds the parsed key of the rows it read when it pages a joined read or loads a relation by query, and that key drops what the column keeps below the millisecond, so a stored row could answer 404 and several rows of the millisecond could answer as none.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {FindOneOptions<E>} read - Find options of the read
	 * @param {string} source - Configuration that requests the read, named in the error
	 * @throws {Error} When the read loads a relation on a driver outside `DATABASE_DRIVER_TYPE_CONSTANT.SOLE_READ_RELATION`
	 */
	public static assertSoleRead<E extends ObjectLiteral>(repository: Repository<E>, read: FindOneOptions<E>, source: string): void {
		const driverType: string = repository.manager.dataSource.options.type;

		if (DATABASE_DRIVER_TYPE_CONSTANT.SOLE_READ_RELATION.has(driverType)) {
			return;
		}

		const relationPath: string | undefined = this.findSoleReadRelation(repository, read);

		if (relationPath !== undefined) {
			throw ErrorException(
				`${source} reads a row by the millisecond its path names and loads relation "${relationPath}" of entity "${repository.metadata.name}": the ${driverType} driver reads a row with its relations back by the key a JavaScript Date holds, which drops what the column keeps below the millisecond, so a stored row could answer 404 and several rows of the millisecond could answer as none. Declare the key column with precision 0 to 3, so the path matches it exactly, or load no relation in the GET`,
			);
		}
	}

	/**
	 * Copies every find operator of a where clause, see `copyOperator`.
	 * TypeORM transforms operands inside the operator, so a statement that shares its where clause with another one, such as a check before a write, must run on a copy: the second statement would transform the operands again and match other rows.
	 * @template W - Where clause type.
	 * @param {EntityMetadata} metadata - Metadata of the entity the where clause filters
	 * @param {W} where - Where clause or an array of its branches
	 * @returns {W} The where clause itself when no column condition of it is an operator, otherwise a copy with operators of its own
	 */
	public static copyConditions<W>(metadata: EntityMetadata, where: W): W {
		return this.mapConditions(metadata, where, (_column: TTypeOrmColumnMetadata, condition: unknown): unknown => this.copyOperator(condition)) as W;
	}

	/**
	 * Finds entities and counts all matches like `Repository.findAndCount` with exact temporal page keys.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository to read from
	 * @param {FindManyOptions<E>} readOptions - Find options of the read
	 * @returns {Promise<[Array<E>, number]>} Entities of the page and the count of all matching entities
	 */
	public static async findAndCount<E extends ObjectLiteral>(repository: Repository<E>, readOptions: FindManyOptions<E>): Promise<[Array<E>, number]> {
		this.assertRelationLoad(repository, readOptions);

		const options: FindManyOptions<E> = this.bindOptions(repository, readOptions);

		if (!this.isRequired(repository, options)) {
			if (!this.isKeyTextRead(repository, options)) {
				return repository.findAndCount(options);
			}

			const builder: SelectQueryBuilder<E> = this.createBuilder(repository, options);

			this.hydrateByKeyText(builder);

			return builder.getManyAndCount();
		}

		return this.withQueryRunner(repository, async (queryRunner: QueryRunner): Promise<[Array<E>, number]> => {
			const items: Array<E> = await this.loadPage(repository, options, queryRunner);
			const countBuilder: SelectQueryBuilder<E> = this.createBuilder(repository, this.override(options, { skip: undefined, take: undefined }), queryRunner);

			// The count deduplicates the keys of a joined read, so a left join that neither filters nor sorts changes no total.
			this.keepNeededJoins(repository, countBuilder, options, false);
			const totalCount: number = await countBuilder.getCount();

			return [items, totalCount];
		});
	}

	/**
	 * Finds entities like `findAndCount`, but stops counting the matches one row above a ceiling, so a page of a large list costs no full count.
	 * A page that shows the total itself runs no count, as TypeORM skips it, and the ceiling applies to that total too.
	 * The count carries only the joins that decide which entities match, see `keepNeededJoins`, and takes no row lock: the locked rows are those of the page.
	 * A repository that defines its own `findAndCount` counts in full, and the ceiling applies to the total it returns.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository to read from
	 * @param {FindManyOptions<E>} readOptions - Find options of the read
	 * @param {number} ceiling - Highest total the read reports
	 * @returns {Promise<IApiFunctionKeyPageLoaderCountedPage<E>>} Entities of the page, the total up to the ceiling, and whether it is exact
	 */
	public static async findAndCountUpTo<E extends ObjectLiteral>(repository: Repository<E>, readOptions: FindManyOptions<E>, ceiling: number): Promise<IApiFunctionKeyPageLoaderCountedPage<E>> {
		this.assertRelationLoad(repository, readOptions);

		const options: FindManyOptions<E> = this.bindOptions(repository, readOptions);

		// A repository with a findAndCount of its own keeps it, with any filter it adds, wherever findAndCount above calls it.
		if (repository.findAndCount !== Repository.prototype.findAndCount && !this.isRequired(repository, options) && !this.isKeyTextRead(repository, options)) {
			const [items, totalCount]: [Array<E>, number] = await repository.findAndCount(options);

			return { isTotalCountExact: totalCount <= ceiling, items, totalCount: Math.min(totalCount, ceiling) };
		}

		return this.withQueryRunner(repository, async (queryRunner: QueryRunner): Promise<IApiFunctionKeyPageLoaderCountedPage<E>> => {
			let items: Array<E>;

			if (this.isRequired(repository, options)) {
				items = await this.loadPage(repository, options, queryRunner);
			} else {
				const builder: SelectQueryBuilder<E> = this.createBuilder(repository, options, queryRunner);

				this.hydrateByKeyText(builder);
				items = await builder.getMany();
			}

			let totalCount: number | undefined = this.readShownTotal(options, items.length);

			if (totalCount === undefined) {
				// Only a dirty read stays: it changes what the count sees, where a row lock would lock every counted row. A named selection would make TypeORM join and select for it.
				const countBuilder: SelectQueryBuilder<E> = this.createBuilder(repository, this.override(options, { lock: options.lock?.mode === "dirty_read" ? options.lock : undefined, select: undefined, skip: undefined, take: undefined }), queryRunner);

				this.keepNeededJoins(repository, countBuilder, options, false);
				totalCount = await ApiFunctionCappedCount.count(repository, countBuilder, ceiling + 1, queryRunner);
			}

			return { isTotalCountExact: totalCount <= ceiling, items, totalCount: Math.min(totalCount, ceiling) };
		});
	}

	/**
	 * Finds entities like `Repository.find` with exact temporal page keys.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository to read from
	 * @param {FindManyOptions<E>} readOptions - Find options of the read
	 * @returns {Promise<Array<E>>} Entities of the page
	 */
	public static async findMany<E extends ObjectLiteral>(repository: Repository<E>, readOptions: FindManyOptions<E>): Promise<Array<E>> {
		this.assertRelationLoad(repository, readOptions);

		const options: FindManyOptions<E> = this.bindOptions(repository, readOptions);

		if (!this.isRequired(repository, options)) {
			if (!this.isKeyTextRead(repository, options)) {
				// eslint-disable-next-line @elsikora/unicorn/no-array-callback-reference -- Repository.find takes find options, not an array callback; a copy would drop inherited protected options.
				return repository.find(options);
			}

			const builder: SelectQueryBuilder<E> = this.createBuilder(repository, options);

			this.hydrateByKeyText(builder);

			return builder.getMany();
		}

		return this.withQueryRunner(repository, (queryRunner: QueryRunner): Promise<Array<E>> => this.loadPage(repository, options, queryRunner));
	}

	/**
	 * Finds entities like `findMany` and reads, in the statement that loads them, the database's own UTC text of microsecond timestamptz fields.
	 * The text is `to_char(<column> AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`, recorded once per entity in the order of the entities, so joins that repeat a row do not matter.
	 * Two rows of one id whose timestamptz key differs below the millisecond hydrate as two entities.
	 * When the read pages in two steps, the selection sits in the step that loads the entities.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository to read from
	 * @param {FindManyOptions<E>} readOptions - Find options of the read
	 * @param {ReadonlyArray<string>} fields - Property paths of the timestamptz columns to read as text, in order
	 * @returns {Promise<IApiFunctionKeyPageLoaderExactPage<E>>} Entities of the page and the exact text of their fields, item by item
	 */
	public static async findManyExact<E extends ObjectLiteral>(repository: Repository<E>, readOptions: FindManyOptions<E>, fields: ReadonlyArray<string>): Promise<IApiFunctionKeyPageLoaderExactPage<E>> {
		this.assertRelationLoad(repository, readOptions);

		const options: FindManyOptions<E> = this.bindOptions(repository, readOptions);

		if (!this.isRequired(repository, options)) {
			return this.readExact(repository, this.createBuilder(repository, options), fields);
		}

		return this.withQueryRunner(repository, async (queryRunner: QueryRunner): Promise<IApiFunctionKeyPageLoaderExactPage<E>> => this.readExact(repository, await this.createPageBuilder(repository, options, queryRunner), fields));
	}

	/**
	 * Finds the first entity like `Repository.findOne` with exact temporal page keys.
	 * A joined read whose where names one row by a whole key runs without a row limit, in one statement: beside a join TypeORM answers a limit with a statement for the keys and a second one for the rows.
	 * A `pessimistic_read` or `pessimistic_write` read on a driver whose row lock refuses a row limit (`DATABASE_DRIVER_TYPE_CONSTANT.ROW_LOCK_REFUSES_ROW_LIMIT`) still locks and loads at most one row, see `findLockedRow`.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository to read from
	 * @param {FindOneOptions<E>} readOptions - Find options of the read
	 * @returns {Promise<E | null>} The first matching entity, or null
	 */
	public static async findOne<E extends ObjectLiteral>(repository: Repository<E>, readOptions: FindOneOptions<E>): Promise<E | null> {
		this.assertRelationLoad(repository, readOptions);

		const options: FindOneOptions<E> = this.bindOptions(repository, readOptions);

		if (this.isUnlimitedRowLock(repository, options)) {
			return this.findLockedRow(repository, options);
		}

		// A repository with a findOne of its own keeps it, and so does a read with an offset. The key is read from the where as given: the bound one holds operators the key check does not know.
		if (!options.lock && !(readOptions as FindManyOptions<E>).skip && repository.findOne === Repository.prototype.findOne && this.isJoinedRead(repository, readOptions) && DatabaseTypeOrmIsUniqueKeyWhere(repository.metadata, readOptions.where)) {
			const keyBuilder: SelectQueryBuilder<E> = this.createBuilder(repository, this.override(options, { take: undefined }));

			this.hydrateByKeyText(keyBuilder);

			return keyBuilder.getOne();
		}

		const pageOptions: FindManyOptions<E> = { ...options, take: 1 };

		if (!this.isRequired(repository, pageOptions)) {
			if (!this.isKeyTextRead(repository, pageOptions)) {
				return repository.findOne(options);
			}

			const builder: SelectQueryBuilder<E> = this.createBuilder(repository, this.override(options, { take: 1 }));

			this.hydrateByKeyText(builder);

			return builder.getOne();
		}

		const items: Array<E> = await this.withQueryRunner(repository, (queryRunner: QueryRunner): Promise<Array<E>> => this.loadPage(repository, pageOptions, queryRunner));

		return items[0] ?? null;
	}

	/**
	 * Finds the one entity a read names like `findOne`, and tells whether the read names several, from the one statement that decides it.
	 * That statement reads at most two rows. A paged read decides on its key page, read as database text and loaded back by that text. A read without joins counts the rows the database returns, because hydration merges rows whose keys a `Date` cannot tell apart; a joined read counts the distinct keys of its rows.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository to read from
	 * @param {FindOneOptions<E>} readOptions - Find options of the read
	 * @returns {Promise<IApiFunctionKeyPageLoaderSole<E>>} The one entity, or null, and whether several rows matched
	 */
	public static async findSole<E extends ObjectLiteral>(repository: Repository<E>, readOptions: FindOneOptions<E>): Promise<IApiFunctionKeyPageLoaderSole<E>> {
		this.assertRelationLoad(repository, readOptions);
		// A scope condition on a relation joins it too, which no route configuration shows before the request.
		this.assertSoleRead(repository, readOptions, `GET of entity "${repository.metadata.name}"`);

		const options: FindOneOptions<E> = this.bindOptions(repository, readOptions);
		const pageOptions: FindManyOptions<E> = this.override(options, { take: SOLE_READ_LIMIT });

		if (this.isRequired(repository, pageOptions)) {
			return this.withQueryRunner(repository, async (queryRunner: QueryRunner): Promise<IApiFunctionKeyPageLoaderSole<E>> => {
				const keyPage: IApiFunctionKeyPageLoaderKeyPage<E> = await this.readKeyPage(repository, pageOptions, queryRunner);

				if (keyPage.keyCount !== 1 || !keyPage.builder) {
					return { isAmbiguous: keyPage.keyCount > 1, item: null };
				}

				this.hydrateByKeyText(keyPage.builder);
				const [item]: Array<E> = await keyPage.builder.getMany();

				return { isAmbiguous: false, item: item ?? null };
			});
		}

		const builder: SelectQueryBuilder<E> = this.createBuilder(repository, pageOptions);

		this.hydrateByKeyText(builder);
		const { entities, raw }: { entities: Array<E>; raw: Array<Record<string, unknown>> } = await builder.getRawAndEntities<Record<string, unknown>>();
		const rowCount: number = builder.expressionMap.joinAttributes.length > 0 ? this.countRawKeys(repository, builder.alias, raw, entities.length) : raw.length;

		return { isAmbiguous: rowCount > 1, item: rowCount > 1 ? null : (entities[0] ?? null) };
	}

	/**
	 * Tells from metadata and options alone whether TypeORM may join a relation in the read: a requested or eager relation, or one its where or order goes through.
	 * The decision builds no query, so no value transformer runs twice.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {FindOneOptions<E>} options - Find options of the read
	 * @returns {boolean} Whether the read may join
	 */
	public static isJoinedRead<E extends ObjectLiteral>(repository: Repository<E>, options: FindOneOptions<E>): boolean {
		if (!(repository as Partial<Pick<Repository<E>, "manager">>).manager?.dataSource?.driver) {
			return false;
		}

		const conditions: ReadonlyArray<unknown> = [options.where, options.order].flat();

		return Object.keys(this.createRelationTree(options.relations)).length > 0 || (options.loadEagerRelations !== false && repository.metadata.eagerRelations.length > 0) || conditions.some((condition: unknown): boolean => typeof condition === "object" && condition !== null && Object.keys(condition).some((key: string): boolean => repository.metadata.findRelationWithPropertyPath(key) !== undefined));
	}

	/**
	 * Rejects to-many `loadRelationIds` relations of the entity whose query binds a temporal column.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {unknown} loadRelationIds - Requested `loadRelationIds` find option
	 * @param {string} sourcePrefix - Configuration that requests the read, as the error prefix
	 * @throws {Error} When a requested relation id query binds a PostgreSQL date or timestamp column
	 */
	private static assertLoadedRelationIds<E extends ObjectLiteral>(repository: Repository<E>, loadRelationIds: unknown, sourcePrefix: string): void {
		if (!loadRelationIds) {
			return;
		}

		const relationPaths: unknown = typeof loadRelationIds === "object" ? (loadRelationIds as { relations?: unknown }).relations : undefined;

		for (const relation of repository.metadata.relations) {
			if (Array.isArray(relationPaths) && !relationPaths.includes(relation.propertyPath)) {
				continue;
			}

			const boundColumn: TTypeOrmColumnMetadata | undefined = this.findRelationIdBinding(repository, repository.metadata, relation);

			if (boundColumn) {
				throw this.createBindingError(`${sourcePrefix}loadRelationIds relation "${relation.propertyPath}" of entity "${repository.metadata.name}"`, boundColumn, 'load the relation with relationLoadStrategy: "join" instead');
			}
		}
	}

	/**
	 * Rejects `@RelationId` properties of the entity, and of its eager relations, whose query binds a temporal column.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {EntityMetadata} metadata - Metadata of an entity the read loads
	 * @param {IApiFunctionKeyPageLoaderWalk} context - Walk state of the read
	 * @param {boolean} [isEager] - Whether the read joins the eager relations of this entity
	 * @throws {Error} When a relation id query binds a PostgreSQL date or timestamp column
	 */
	private static assertRelationIds<E extends ObjectLiteral>(repository: Repository<E>, metadata: EntityMetadata, context: IApiFunctionKeyPageLoaderWalk, isEager: boolean = context.isEager): void {
		// Only an eager walk recurses, so only an eager walk can revisit an entity.
		if (isEager) {
			if (context.checkedEntities.has(metadata)) {
				return;
			}

			context.checkedEntities.add(metadata);
		}

		for (const relationId of metadata.relationIds) {
			const boundColumn: TTypeOrmColumnMetadata | undefined = this.findRelationIdBinding(repository, metadata, relationId.relation);

			if (boundColumn) {
				throw this.createBindingError(`${context.sourcePrefix}@RelationId property "${relationId.propertyName}" of entity "${metadata.name}"`, boundColumn, 'load the relation with relationLoadStrategy: "join" instead');
			}
		}

		if (isEager) {
			for (const relation of metadata.eagerRelations) {
				this.assertRelationIds(repository, relation.inverseEntityMetadata, context, true);
			}
		}
	}

	/**
	 * Walks requested relations and rejects the first load whose query binds a temporal column.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {EntityMetadata} metadata - Metadata of the entity that owns this level of relations
	 * @param {Record<string, unknown>} relationTree - Requested relations of this level
	 * @param {string} parentPath - Relation path of this level
	 * @param {IApiFunctionKeyPageLoaderWalk} context - Walk state of the read
	 * @param {string} [embedPrefix] - Property path of the embedded part of this level
	 * @throws {Error} When a relation load binds a PostgreSQL date or timestamp column
	 */
	private static assertRelationTree<E extends ObjectLiteral>(repository: Repository<E>, metadata: EntityMetadata, relationTree: Record<string, unknown>, parentPath: string, context: IApiFunctionKeyPageLoaderWalk, embedPrefix?: string): void {
		for (const [key, value] of Object.entries(relationTree)) {
			if (!value) {
				continue;
			}

			const propertyPath: string = embedPrefix ? `${embedPrefix}.${key}` : key;
			const relation: RelationMetadata | undefined = metadata.findRelationWithPropertyPath(propertyPath);

			if (!relation) {
				if (metadata.findEmbeddedWithPropertyPath(propertyPath) && typeof value === "object") {
					this.assertRelationTree(repository, metadata, value as Record<string, unknown>, parentPath, context, propertyPath);
				}

				continue;
			}

			const relationPath: string = parentPath ? `${parentPath}.${propertyPath}` : propertyPath;
			const boundColumn: TTypeOrmColumnMetadata | undefined = context.isQueryStrategy ? this.findRelationBinding(repository, metadata, relation) : undefined;

			if (boundColumn) {
				throw this.createBindingError(`${context.sourcePrefix}relation "${relationPath}" of entity "${repository.metadata.name}" with relationLoadStrategy "query"`, boundColumn, 'use relationLoadStrategy: "join"');
			}

			// A "query" relation loads through its own find, which joins eager relations whatever the read sets for loadEagerRelations.
			this.assertRelationIds(repository, relation.inverseEntityMetadata, context, context.isEager || context.isQueryStrategy);

			if (typeof value === "object") {
				this.assertRelationTree(repository, relation.inverseEntityMetadata, value as Record<string, unknown>, relationPath, context);
			}
		}
	}

	/**
	 * Binds the conditions of a where clause, see `bindCondition`.
	 * @param {Driver} driver - Driver of the read
	 * @param {EntityMetadata} metadata - Metadata of the entity the where clause filters
	 * @param {unknown} where - Where clause or an array of its branches
	 * @returns {unknown} The where clause itself when nothing binds, otherwise a copy with the bound conditions
	 */
	private static bindBranch(driver: Driver, metadata: EntityMetadata, where: unknown): unknown {
		return this.mapConditions(metadata, where, (column: TTypeOrmColumnMetadata, condition: unknown): unknown => this.bindCondition(driver, column, condition));
	}

	/**
	 * Binds the operands of a `timestamptz` column condition through the column transformers once, and a `Date` they return as canonical UTC text.
	 * A condition that binds so becomes operators that TypeORM binds without the column transformer, and a condition already bound so stays as it is.
	 * @param {Driver} driver - Driver of the read
	 * @param {TTypeOrmColumnMetadata} column - Column the condition filters
	 * @param {unknown} condition - Plain value or find operator of the column
	 * @returns {unknown} The condition itself when nothing binds, otherwise the bound condition
	 */
	private static bindCondition(driver: Driver, column: TTypeOrmColumnMetadata, condition: unknown): unknown {
		// A bound operator already went through the column transformer, so binding it again would hand the transformer its output.
		if (condition instanceof ApiFunctionBoundOperator) {
			return condition;
		}

		const columnType: string = driver.normalizeType(column);
		const driverType: string = driver.options.type;

		// A transformer may return a Date for any operand, so a transformed instant column binds every condition itself.
		const isInstantText: boolean = DATABASE_COLUMN_TYPE_CONSTANT.INSTANT.has(columnType) && DATABASE_DRIVER_TYPE_CONSTANT.NODE_POSTGRES.has(driverType) && (column.transformer !== undefined || this.hasDate(condition));
		// TypeORM hands the transformer the operators of a composed condition, so a transformed temporal column binds those itself.
		const isComposedTransform: boolean = column.transformer !== undefined && this.isTemporalType(columnType) && this.isComposed(condition);

		// TypeORM handles a null or undefined condition by its invalidWhereValuesBehavior option, without the transformer.
		if ((!isInstantText && !isComposedTransform) || condition === null || condition === undefined) {
			return condition;
		}

		// A bound operator keeps TypeORM from running the column transformer on it, so each operand TypeORM would transform runs through the helper instead.
		const bindOperand = (operand: unknown, isParameter: boolean): unknown => {
			if (operand instanceof ApiFunctionBoundOperator) {
				return operand;
			}

			if (InstanceChecker.isFindOperator(operand)) {
				const operator: FindOperator<unknown> = operand as FindOperator<unknown>;
				// The value getter unwraps a nested operator, while child keeps it.
				const value: unknown = operator.child ?? operator.value;
				const bindItem = (item: unknown): unknown => bindOperand(item, operator.useParameter);

				return new ApiFunctionBoundOperator<unknown>(Array.isArray(value) && operator.multipleParameters ? value.map((item: unknown): unknown => bindItem(item)) : bindItem(value), column.transformer, operator);
			}

			return isParameter ? DatabaseTypeOrmBindInstant(operand, columnType, driverType, column.transformer) : operand;
		};

		return InstanceChecker.isFindOperator(condition) ? bindOperand(condition, true) : new ApiFunctionBoundOperator<unknown>(bindOperand(condition, true), column.transformer);
	}

	/**
	 * Binds the `Date` conditions of PostgreSQL `timestamptz` columns as canonical UTC text, after the column transformer.
	 * pg serializes a `Date` through a local offset truncated to whole minutes, so filters, scopes, and keys of any read would miss the instant otherwise.
	 * Before that, on every driver, the constant bounds on join columns of a composite owning to-one relation pass on to the columns they reference (`ApiFunctionJoinColumnBound`), and a SQLite-family data source starts hydrating `datetime` text as UTC (`DatabaseTypeOrmHydrateUtcDatetime`).
	 * @template O The find options type
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {O} options - Find options of the read
	 * @returns {O} The options themselves when no column condition is an operator and nothing binds or passes on, otherwise a copy with a where clause of its own and the same prototype
	 */
	private static bindOptions<O extends FindOneOptions<E>, E extends ObjectLiteral>(repository: Repository<E>, options: O): O {
		const where: unknown = options.where;
		const driver: Driver | undefined = (repository as Partial<Pick<Repository<E>, "manager">>).manager?.dataSource?.driver;

		if (!driver) {
			return options;
		}

		DatabaseTypeOrmHydrateUtcDatetime(repository.manager.dataSource);

		// Bounds pass on to the joined columns first, so the copies bind like the conditions they copy.
		const boundWhere: unknown = this.bindBranch(driver, repository.metadata, ApiFunctionJoinColumnBound.propagate(repository.metadata, where, options.withDeleted === true));

		// TypeORM transforms the operands of a column with a `transformer` inside the operator, so a read works on operators of its own: the caller can use the same ones again, and a bound passed on, which sits under two columns, is transformed once for each.
		const ownWhere: unknown = this.copyConditions(repository.metadata, boundWhere);

		if (ownWhere === where) {
			return options;
		}

		const boundOptions: O = Object.create(Object.getPrototypeOf(options) as null | object) as O;

		for (const key of Reflect.ownKeys(options)) {
			const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(options, key);

			if (descriptor && key !== "where") {
				Object.defineProperty(boundOptions, key, descriptor);
			}
		}

		// eslint-disable-next-line @elsikora/typescript/naming-convention
		Object.defineProperty(boundOptions, "where", { configurable: true, enumerable: true, value: ownWhere, writable: true });

		return boundOptions;
	}

	/**
	 * Brackets the WHERE that find options gave a builder, so a condition added after it applies to every branch of an array WHERE.
	 * TypeORM 1 internal: `setFindOptions` adds an array WHERE as one string clause whose branches a top-level OR joins without brackets, and no public API brackets it.
	 * @template E The entity type
	 * @param {SelectQueryBuilder<E>} builder - Builder with the find options applied
	 * @returns {SelectQueryBuilder<E>} The same builder
	 */
	private static bracketFindWhere<E extends ObjectLiteral>(builder: SelectQueryBuilder<E>): SelectQueryBuilder<E> {
		builder.expressionMap.wheres = builder.expressionMap.wheres.map((clause: SelectQueryBuilder<E>["expressionMap"]["wheres"][number]): SelectQueryBuilder<E>["expressionMap"]["wheres"][number] => (typeof clause.condition === "string" ? { ...clause, condition: `(${clause.condition})` } : clause));

		return builder;
	}

	/**
	 * Copies a find operator with the operators nested in it, so a transformation of the copy leaves the original alone.
	 * TypeORM 1 internal: an operator holds its operands in `_value` and `transformValue` replaces them there; every other field is only read.
	 * @param {unknown} condition - Condition of a column
	 * @returns {unknown} A copy of an operator, any other value as it is
	 */
	private static copyOperator(condition: unknown): unknown {
		if (!InstanceChecker.isFindOperator(condition)) {
			return condition;
		}

		const value: unknown = Reflect.get(condition, OPERATOR_VALUE_PROPERTY);

		return Object.create(Object.getPrototypeOf(condition) as object, {
			...Object.getOwnPropertyDescriptors(condition),
			// Writable also in the copy of a frozen operator, because TypeORM writes the transformed operands here.
			// eslint-disable-next-line @elsikora/typescript/naming-convention
			[OPERATOR_VALUE_PROPERTY]: { configurable: true, enumerable: true, value: Array.isArray(value) ? value.map((item: unknown): unknown => this.copyOperator(item)) : this.copyOperator(value), writable: true },
		}) as unknown;
	}

	/**
	 * Counts the distinct primary keys of the raw rows of a joined read, by the values the driver returns for them.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {string} alias - Main alias of the read
	 * @param {ReadonlyArray<Record<string, unknown>>} raw - Raw rows of the statement that loaded the entities
	 * @param {number} entityCount - Count of hydrated entities, used when a key column is not among the raw selections
	 * @returns {number} Count of distinct keys
	 */
	private static countRawKeys<E extends ObjectLiteral>(repository: Repository<E>, alias: string, raw: ReadonlyArray<Record<string, unknown>>, entityCount: number): number {
		const keyAliases: Array<string> = repository.metadata.primaryColumns.map((column: TTypeOrmColumnMetadata): string => `${alias}_${column.databaseName}`);

		if (raw.some((row: Record<string, unknown>): boolean => keyAliases.some((keyAlias: string): boolean => !Object.hasOwn(row, keyAlias)))) {
			return entityCount;
		}

		const keys: Set<string> = new Set<string>(raw.map((row: Record<string, unknown>): string => JSON.stringify(keyAliases.map((keyAlias: string): unknown => (row[keyAlias] instanceof Date ? row[keyAlias].toISOString() : row[keyAlias])))));

		return keys.size;
	}

	/**
	 * Creates the error of a relation load that binds a temporal column and writes its exact text to the error log.
	 * Readers answer such an error with a generic server error, so the log is where the recipe stays visible.
	 * @param {string} subject - Relation load that fails, with its configuration
	 * @param {TTypeOrmColumnMetadata} column - Temporal column the load binds
	 * @param {string} recipe - Supported way to load the relation
	 * @returns {Error} Error to throw
	 */
	private static createBindingError(subject: string, column: TTypeOrmColumnMetadata, recipe: string): Error {
		const message: string = `${subject} cannot load because its query filters by the PostgreSQL date or timestamp column "${column.databaseName}" of entity "${column.entityMetadata.name}", which pg binds through a local offset truncated to whole minutes; ${recipe}`;

		LoggerUtility.getLogger("ApiFunctionKeyPageLoader").error(message);

		return ErrorException(message);
	}

	/**
	 * Creates a query builder the way `EntityManager.find` does, over conditions of its own, see `withOwnConditions`.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository to read from
	 * @param {FindManyOptions<E>} options - Find options of the read
	 * @param {QueryRunner} [queryRunner] - Query runner of the read
	 * @returns {SelectQueryBuilder<E>} Query builder with the find options applied
	 */
	private static createBuilder<E extends ObjectLiteral>(repository: Repository<E>, options: FindManyOptions<E>, queryRunner?: QueryRunner): SelectQueryBuilder<E> {
		return repository.manager.createQueryBuilder<E>(repository.metadata.target, repository.metadata.name, queryRunner).setFindOptions(this.withOwnConditions(repository.metadata, options));
	}

	/**
	 * Builds the primary key text of an entity, or of the key values a raw row hydrates to, the same way for both.
	 * @param {ReadonlyArray<unknown>} values - Hydrated primary key values in primary column order
	 * @returns {string} Key text
	 * @throws {Error} When a key value has no stable text
	 */
	private static createExactKey(values: ReadonlyArray<unknown>): string {
		return JSON.stringify(
			values.map((value: unknown): string => {
				if (value instanceof Date) {
					if (Number.isNaN(value.getTime())) {
						throw ErrorException("Exact page read a primary key with an invalid date");
					}

					return `date:${value.toISOString()}`;
				}

				if (Buffer.isBuffer(value)) {
					return `buffer:${value.toString("hex")}`;
				}

				if (typeof value === "string" || typeof value === "number" || typeof value === "bigint" || typeof value === "boolean") {
					return `${typeof value}:${String(value)}`;
				}

				throw ErrorException("Exact page read a primary key value without a stable text");
			}),
		);
	}

	/**
	 * Builds the step of one page that loads the entities: the keys first as PostgreSQL text, then a builder of exactly those keys.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository to read from
	 * @param {FindManyOptions<E>} options - Find options of the read
	 * @param {QueryRunner} queryRunner - Query runner of both steps
	 * @returns {Promise<SelectQueryBuilder<E> | undefined>} Builder of the entities of the page in page order, or undefined when the page is empty
	 */
	private static async createPageBuilder<E extends ObjectLiteral>(repository: Repository<E>, options: FindManyOptions<E>, queryRunner: QueryRunner): Promise<SelectQueryBuilder<E> | undefined> {
		const keyPage: IApiFunctionKeyPageLoaderKeyPage<E> = await this.readKeyPage(repository, options, queryRunner);

		return keyPage.builder;
	}

	/**
	 * Names the raw value of an entity column the way TypeORM 1 does (internal: `DriverUtils.buildAlias`, which the package exports map does not expose): `<alias>_<column>`, or past the driver's alias length the SHA-1 hex of that name cut to the length.
	 * @param {Driver} driver - Driver of the read
	 * @param {string} aliasName - Alias of the entity in the statement
	 * @param {string} columnName - Database name of the column
	 * @returns {string} Raw alias TypeORM reads the column from
	 */
	private static createRawAlias(driver: Driver, aliasName: string, columnName: string): string {
		const alias: string = `${aliasName}_${columnName}`;
		const maxAliasLength: number | undefined = driver.maxAliasLength;

		// SHA-1 here only reproduces the name TypeORM gives the column; it guards nothing.
		// eslint-disable-next-line @elsikora/sonar/hashing -- the raw alias must equal TypeORM's, which hashes with SHA-1
		return maxAliasLength && maxAliasLength > 0 && alias.length > maxAliasLength ? createHash("sha1").update(alias).digest("hex").slice(0, maxAliasLength) : alias;
	}

	/**
	 * Converts requested relations into the object form of TypeORM find options.
	 * @param {unknown} relations - Requested relations as property paths or an object
	 * @returns {Record<string, unknown>} Requested relations as an object
	 */
	private static createRelationTree(relations: unknown): Record<string, unknown> {
		if (!Array.isArray(relations)) {
			return typeof relations === "object" && relations !== null ? (relations as Record<string, unknown>) : {};
		}

		const relationTree: Record<string, unknown> = {};

		for (const relationPath of relations) {
			let level: Record<string, unknown> = relationTree;

			for (const segment of String(relationPath).split(".")) {
				const child: unknown = level[segment];
				const nextLevel: Record<string, unknown> = typeof child === "object" && child !== null ? (child as Record<string, unknown>) : {};

				level[segment] = nextLevel;
				level = nextLevel;
			}
		}

		return relationTree;
	}

	/**
	 * Reads and locks at most one row on a driver whose row lock refuses a row limit, where TypeORM's `findOne` would add one.
	 * A read without joins and without an order limits itself by `ROWNUM <= 1` in the statement that locks, which Oracle reads before it locks.
	 * A joined or ordered read reads the key of its first row without a lock, then locks and loads the row of that key that still meets the whole read; when a concurrent write moved that row out of the read meanwhile, it reads the next first key, and it answers null after `LOCKED_ROW_READ_ATTEMPTS` keys missed.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository to read from
	 * @param {FindOneOptions<E>} options - Bound find options of the read, with its row lock
	 * @returns {Promise<E | null>} The locked entity, or null
	 */
	private static async findLockedRow<E extends ObjectLiteral>(repository: Repository<E>, options: FindOneOptions<E>): Promise<E | null> {
		const lockedBuilder: SelectQueryBuilder<E> = this.createBuilder(repository, options);
		// TypeORM 1 internal: `expressionMap.joinAttributes` holds every join the find options apply, those of WHERE and ORDER included; no public API exposes them.
		const isOrdered: boolean = options.order !== undefined && Object.keys(options.order).length > 0;

		if (!isOrdered && lockedBuilder.expressionMap.joinAttributes.length === 0) {
			return this.bracketFindWhere(lockedBuilder).andWhere("ROWNUM <= 1").getOne();
		}

		const primaryColumns: Array<TTypeOrmColumnMetadata> = repository.metadata.primaryColumns;
		// eslint-disable-next-line @elsikora/typescript/naming-convention -- TypeORM owns this fixed FindOneOptions field.
		const keyRead: FindOneOptions<E> = this.override(options, { loadEagerRelations: false, lock: undefined, relations: undefined, select: Object.fromEntries(primaryColumns.map((column: TTypeOrmColumnMetadata): [string, boolean] => [column.propertyName, true])) as FindOneOptions<E>["select"] });

		for (let attempt: number = 0; attempt < LOCKED_ROW_READ_ATTEMPTS; attempt++) {
			const keyRow: E | null = await repository.findOne(this.withOwnConditions(repository.metadata, keyRead));

			if (!keyRow) {
				return null;
			}

			const item: E | null = await this.bracketFindWhere(this.createBuilder(repository, options)).andWhereInIds(repository.metadata.getEntityIdMap(keyRow)).getOne();

			if (item) {
				return item;
			}
		}

		return null;
	}

	/**
	 * Finds the alias of the join that reaches the column of an order, through its to-one relations.
	 * The key page builder sorts by the find order, so TypeORM has joined every relation of the path; a relation joined twice, as an eager relation and for the order, gives the same value through either join, and the join the order needs is taken.
	 * @param {SelectQueryBuilder<ObjectLiteral>} builder - Key page builder with its joins kept
	 * @param {IApiFunctionKeyPageLoaderOrder} order - Order of the key page
	 * @param {ReadonlySet<string>} neededAliases - Aliases of the joins the where clause and the order need
	 * @returns {string} Alias of the entity that holds the order column
	 * @throws {Error} When the builder holds no join for a relation of the path
	 */
	private static findOrderAlias(builder: SelectQueryBuilder<ObjectLiteral>, order: IApiFunctionKeyPageLoaderOrder, neededAliases: ReadonlySet<string>): string {
		let alias: string = builder.alias;

		for (const relation of order.relations) {
			const parentAlias: string = alias;
			// TypeORM 1 internal: `expressionMap.joinAttributes` holds the joins the find order added.
			const candidates: Array<TTypeOrmJoinAttribute> = builder.expressionMap.joinAttributes.filter((join: TTypeOrmJoinAttribute): boolean => join.parentAlias === parentAlias && join.relation?.propertyPath === relation.propertyPath);
			const join: TTypeOrmJoinAttribute | undefined = candidates.find((candidate: TTypeOrmJoinAttribute): boolean => neededAliases.has(candidate.alias.name)) ?? candidates[0];

			if (!join) {
				throw ErrorException(`Paged read of entity "${builder.expressionMap.mainAlias?.metadata.name ?? builder.alias}" found no join for relation "${relation.propertyPath}" of its order`);
			}

			alias = join.alias.name;
		}

		return alias;
	}

	/**
	 * Finds the temporal column that a separate relation query binds from the loaded entities.
	 * The query filters by the primary key of the loaded entities, or by the join values on either side of the relation.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {EntityMetadata} metadata - Metadata of the loaded entities
	 * @param {RelationMetadata} relation - Relation the query loads
	 * @returns {TTypeOrmColumnMetadata | undefined} The bound PostgreSQL date or timestamp column, if any
	 */
	private static findRelationBinding<E extends ObjectLiteral>(repository: Repository<E>, metadata: EntityMetadata, relation: RelationMetadata): TTypeOrmColumnMetadata | undefined {
		const primaryColumn: TTypeOrmColumnMetadata | undefined = metadata.primaryColumns.find((column: TTypeOrmColumnMetadata): boolean => this.isTemporalColumn(repository, column));

		if (primaryColumn) {
			return primaryColumn;
		}

		// TypeORM 1 gives every join column the type of its referenced column, so the join columns alone tell the bound types.
		const joinColumns: Array<TTypeOrmColumnMetadata> = [...relation.joinColumns, ...relation.inverseJoinColumns, ...(relation.inverseRelation?.joinColumns ?? []), ...(relation.inverseRelation?.inverseJoinColumns ?? [])];

		return joinColumns.find((column: TTypeOrmColumnMetadata): boolean => this.isTemporalColumn(repository, column));
	}

	/**
	 * Finds the temporal column that the relation id query of a relation binds from the loaded entities.
	 * Ids of a many-to-one or owning one-to-one relation come from the loaded row itself, so only other relations run a query.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {EntityMetadata} metadata - Metadata of the loaded entities
	 * @param {RelationMetadata} relation - Relation whose ids load
	 * @returns {TTypeOrmColumnMetadata | undefined} The bound PostgreSQL date or timestamp column, if any
	 */
	private static findRelationIdBinding<E extends ObjectLiteral>(repository: Repository<E>, metadata: EntityMetadata, relation: RelationMetadata): TTypeOrmColumnMetadata | undefined {
		return relation.isManyToOne || relation.isOneToOneOwner ? undefined : this.findRelationBinding(repository, metadata, relation);
	}

	/**
	 * Finds a relation a read loads: an eager relation the read keeps, a requested relation, or a relation its conditions join.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {FindOneOptions<E>} read - Find options of the read
	 * @returns {string | undefined} Property path of the first relation the read loads, if any
	 */
	private static findSoleReadRelation<E extends ObjectLiteral>(repository: Repository<E>, read: FindOneOptions<E>): string | undefined {
		const eagerRelation: RelationMetadata | undefined = read.loadEagerRelations === false ? undefined : repository.metadata.eagerRelations[0];

		if (eagerRelation) {
			return eagerRelation.propertyPath;
		}

		const requestedRelation: [string, unknown] | undefined = Object.entries(this.createRelationTree(read.relations)).find(([, include]: [string, unknown]): boolean => include !== false && include !== undefined);

		if (requestedRelation) {
			return requestedRelation[0];
		}

		// TypeORM 1 internal: `expressionMap.joinAttributes` lists every join the find options apply; no public API exposes them.
		const [joinAttribute]: ReadonlyArray<SelectQueryBuilder<E>["expressionMap"]["joinAttributes"][number]> = this.createBuilder(repository, read).expressionMap.joinAttributes;

		return joinAttribute ? (joinAttribute.relation?.propertyPath ?? joinAttribute.alias.name) : undefined;
	}

	/**
	 * Tells whether a column condition holds a `Date`, also inside composed operators.
	 * @param {unknown} value - Plain value, find operator, or operand list
	 * @returns {boolean} True when a `Date` would bind
	 */
	private static hasDate(value: unknown): boolean {
		if (value instanceof Date) {
			return true;
		}

		if (InstanceChecker.isFindOperator(value)) {
			// The value getter unwraps nested operators down to their operands.
			return this.hasDate((value as FindOperator<unknown>).value);
		}

		return Array.isArray(value) && value.some((item: unknown): boolean => this.hasDate(item));
	}

	/**
	 * Walks the entities a read hydrates and tells whether one of them has a key that stores below the millisecond.
	 * @param {Driver} driver - Driver of the read
	 * @param {EntityMetadata} metadata - Entity of this level
	 * @param {Record<string, unknown>} relationTree - Requested relations of this level
	 * @param {boolean} isEager - Whether the read joins eager relations
	 * @param {Set<EntityMetadata>} visited - Entities already walked through eager relations
	 * @param {string} [embedPrefix] - Property path of the embedded part of this level
	 * @returns {boolean} Whether a hydrated entity has such a key
	 */
	private static hasSubMillisecondKey(driver: Driver, metadata: EntityMetadata, relationTree: Record<string, unknown>, isEager: boolean, visited: Set<EntityMetadata>, embedPrefix?: string): boolean {
		if (!embedPrefix && metadata.primaryColumns.some((column: TTypeOrmColumnMetadata): boolean => DatabaseTypeOrmIsSubMillisecondKey(driver, column))) {
			return true;
		}

		for (const [key, value] of Object.entries(relationTree)) {
			if (!value) {
				continue;
			}

			const propertyPath: string = embedPrefix ? `${embedPrefix}.${key}` : key;
			const relation: RelationMetadata | undefined = metadata.findRelationWithPropertyPath(propertyPath);
			const childTree: Record<string, unknown> = typeof value === "object" ? (value as Record<string, unknown>) : {};

			if (relation ? this.hasSubMillisecondKey(driver, relation.inverseEntityMetadata, childTree, isEager, visited) : metadata.findEmbeddedWithPropertyPath(propertyPath) !== undefined && this.hasSubMillisecondKey(driver, metadata, childTree, isEager, visited, propertyPath)) {
				return true;
			}
		}

		if (!isEager || embedPrefix || visited.has(metadata)) {
			return false;
		}

		visited.add(metadata);

		return metadata.eagerRelations.some((relation: RelationMetadata): boolean => this.hasSubMillisecondKey(driver, relation.inverseEntityMetadata, {}, isEager, visited));
	}

	/**
	 * Makes TypeORM hydrate one entity per row of a node-postgres key that stores below the millisecond, by the database's own text of the key.
	 * TypeORM groups the rows of a statement into entities, for the main alias and for every selected join, by the raw key values the driver returns. pg returns a timestamp as a `Date`, which drops what the column keeps below the millisecond, so two rows of one id in one millisecond would hydrate as one entity.
	 * For every such key column of the main alias and of each selected join, the statement also selects the key as text with six fractional digits (UTC for an instant), and that text replaces the raw `Date` before TypeORM groups the rows. The swap lives on this builder only (TypeORM 1 internal: `SelectQueryBuilder.loadRawResults`; no public API runs between the query and the grouping), so no clone, later statement, scope or subscriber sees it.
	 * The text replaces a key only after the driver hydrates it to the very `Date` pg returned; a value before the common era keeps its raw `Date`.
	 * A read whose aliases have no such key column is left exactly as it was, without an extra selection.
	 * @template E The entity type
	 * @param {SelectQueryBuilder<E>} builder - Builder of the statement that loads the entities, with its find options applied
	 * @returns {ReadonlyMap<number, string> | undefined} Alias of the selected key text of the main alias by primary column index, or undefined when the read has no key that stores below the millisecond
	 * @throws {Error} When a raw row lacks the value TypeORM reads a key from, or the text of a key hydrates to another instant than pg returned
	 */
	private static hydrateByKeyText<E extends ObjectLiteral>(builder: SelectQueryBuilder<E>): ReadonlyMap<number, string> | undefined {
		const driver: Driver = builder.dataSource.driver;

		if (!DATABASE_DRIVER_TYPE_CONSTANT.NODE_POSTGRES.has(driver.options.type)) {
			return undefined;
		}

		const mainAlias: SelectQueryBuilder<E>["expressionMap"]["mainAlias"] = builder.expressionMap.mainAlias;
		// TypeORM 1 internal: the joins find options apply sit in `expressionMap.joinAttributes`; a join hydrates entities only when it selects them.
		const aliases: Array<{ aliasName: string; metadata: EntityMetadata }> = [...(mainAlias?.hasMetadata ? [{ aliasName: mainAlias.name, metadata: mainAlias.metadata }] : []), ...builder.expressionMap.joinAttributes.filter((join: TTypeOrmJoinAttribute): boolean => join.isSelected && join.alias.hasMetadata).map((join: TTypeOrmJoinAttribute): { aliasName: string; metadata: EntityMetadata } => ({ aliasName: join.alias.name, metadata: join.alias.metadata }))];
		const mainTextAliases: Map<number, string> = new Map<number, string>();
		const textColumns: Array<{ alias: string; column: TTypeOrmColumnMetadata; entityName: string; rawAlias: string }> = [];

		for (const [aliasIndex, { aliasName, metadata }] of aliases.entries()) {
			for (const [index, column] of metadata.primaryColumns.entries()) {
				if (!DatabaseTypeOrmIsSubMillisecondKey(driver, column)) {
					continue;
				}

				const alias: string = aliasIndex === 0 && aliasName === mainAlias?.name ? `${KEY_TEXT_ALIAS_PREFIX}_${String(index)}` : `${KEY_TEXT_ALIAS_PREFIX}_j${String(aliasIndex)}_${String(index)}`;
				const value: string = `${builder.escape(aliasName)}.${builder.escape(column.databaseName)}`;
				const isInstant: boolean = DATABASE_COLUMN_TYPE_CONSTANT.INSTANT.has(driver.normalizeType(column));

				// An instant reads as UTC text; a timestamp without a time zone reads as the wall-clock text pg also parses as local time.
				builder.addSelect(isInstant ? `to_char(${value} AT TIME ZONE 'UTC', '${API_CONTROLLER_CURSOR_EXACT_TIMESTAMP_FORMAT}${EXACT_VALUE_ERA_FORMAT}')` : `to_char(${value}, '${KEY_TEXT_LOCAL_TIMESTAMP_FORMAT}${EXACT_VALUE_ERA_FORMAT}')`, alias);

				if (aliasIndex === 0) {
					mainTextAliases.set(index, alias);
				}

				textColumns.push({ alias, column, entityName: metadata.name, rawAlias: this.createRawAlias(driver, aliasName, column.databaseName) });
			}
		}

		if (textColumns.length === 0) {
			return undefined;
		}

		const loadRawResults: (queryRunner: QueryRunner) => Promise<Array<Record<string, unknown>>> = (Reflect.get(builder, "loadRawResults") as (queryRunner: QueryRunner) => Promise<Array<Record<string, unknown>>>).bind(builder);

		Reflect.set(builder, "loadRawResults", async (queryRunner: QueryRunner): Promise<Array<Record<string, unknown>>> => {
			const rows: Array<Record<string, unknown>> = await loadRawResults(queryRunner);

			for (const row of rows) {
				for (const { alias, column, entityName, rawAlias } of textColumns) {
					if (!Object.hasOwn(row, rawAlias)) {
						throw ErrorException(`Read of entity "${entityName}" found no raw value "${rawAlias}" of its primary key`);
					}

					const text: unknown = row[alias];
					const key: unknown = row[rawAlias];

					// A left join without a match, and a value before the common era, keep what pg returned.
					if (!(key instanceof Date) || typeof text !== "string" || !text.endsWith(EXACT_VALUE_COMMON_ERA)) {
						continue;
					}

					const exactText: string = text.slice(0, -EXACT_VALUE_COMMON_ERA.length);
					const hydrated: unknown = driver.prepareHydratedValue(exactText, column);

					if (!(hydrated instanceof Date) || hydrated.getTime() !== key.getTime()) {
						throw ErrorException(`Read of entity "${entityName}" read key text "${exactText}" that hydrates to another instant than the driver returned for "${column.databaseName}"`);
					}

					row[rawAlias] = exactText;
				}
			}

			return rows;
		});

		return mainTextAliases;
	}

	/**
	 * Tells whether a condition is an operator over a list of operators, such as `And`, also under `Not`.
	 * @param {unknown} condition - Condition of one column
	 * @returns {boolean} Whether TypeORM would hand the column transformer an operator
	 */
	private static isComposed(condition: unknown): boolean {
		if (!InstanceChecker.isFindOperator(condition)) {
			return false;
		}

		const operator: FindOperator<unknown> = condition as FindOperator<unknown>;

		// TypeORM transforms through Not itself, so only an operator list, also under Not, hands the transformer an operator.
		return operator.child === undefined ? Array.isArray(operator.value) && operator.value.some((item: unknown): boolean => InstanceChecker.isFindOperator(item)) : this.isComposed(operator.child);
	}

	/**
	 * Tells from metadata alone whether a node-postgres read hydrates an entity whose key stores below the millisecond: the read entity, a requested relation, or an eager relation they join.
	 * A read that hydrates none goes through the repository method, which builds today's statement; the decision builds no query, so no value transformer runs twice.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository to read from
	 * @param {FindManyOptions<E>} options - Find options of the read
	 * @returns {boolean} Whether the read must hydrate keys by their text
	 */
	private static isKeyTextRead<E extends ObjectLiteral>(repository: Repository<E>, options: FindManyOptions<E>): boolean {
		if (!this.isNodePostgres(repository)) {
			return false;
		}

		return this.hasSubMillisecondKey(repository.manager.dataSource.driver, repository.metadata, this.createRelationTree(options.relations), options.loadEagerRelations !== false, new Set<EntityMetadata>());
	}

	/**
	 * Tells whether the repository reads through a driver that binds by node-postgres.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @returns {boolean} Whether the driver is PostgreSQL or CockroachDB
	 */
	private static isNodePostgres<E extends ObjectLiteral>(repository: Repository<E>): boolean {
		const dataSource: Partial<DataSource> | undefined = (repository as Partial<Pick<Repository<E>, "manager">>).manager?.dataSource;

		return DATABASE_DRIVER_TYPE_CONSTANT.NODE_POSTGRES.has(dataSource?.driver?.options.type ?? "");
	}

	/**
	 * Tells whether TypeORM would page the read in two steps over parsed temporal keys: the read entity's key is temporal, or the read hydrates a joined entity whose key stores below the millisecond.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository to read from
	 * @param {FindManyOptions<E>} options - Find options of the read
	 * @returns {boolean} Whether the loader must page the read
	 */
	private static isRequired<E extends ObjectLiteral>(repository: Repository<E>, options: FindManyOptions<E>): boolean {
		if (!this.isNodePostgres(repository) || (!options.skip && !options.take)) {
			return false;
		}

		const hasTemporalPrimaryColumn: boolean = repository.metadata.primaryColumns.some((column: TTypeOrmColumnMetadata): boolean => this.isTemporalColumn(repository, column));

		// TypeORM's two-step page loads its rows through a clone, which reads no key text, so a read that hydrates a joined key below the millisecond pages here too.
		if (!hasTemporalPrimaryColumn && !this.isKeyTextRead(repository, options)) {
			return false;
		}

		// TypeORM 1 internal: SelectQueryBuilder pages in two steps exactly when `expressionMap.joinAttributes` is not empty; no public API exposes the joins applied by find options.
		return this.createBuilder(repository, options).expressionMap.joinAttributes.length > 0;
	}

	/**
	 * Tells whether pg hydrates the column into a `Date`.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {TTypeOrmColumnMetadata} column - Column to check
	 * @returns {boolean} Whether the column is a PostgreSQL date or timestamp
	 */
	private static isTemporalColumn<E extends ObjectLiteral>(repository: Repository<E>, column: TTypeOrmColumnMetadata): boolean {
		return this.isTemporalType(repository.manager.dataSource.driver.normalizeType(column));
	}

	/**
	 * Checks whether a driver-normalized column type stores a date, a date-time, or an instant.
	 * @param {string} columnType - Column type as the active driver normalizes it
	 * @returns {boolean} Whether the type is a date, date-time, or instant type
	 */
	private static isTemporalType(columnType: string): boolean {
		return DATABASE_COLUMN_TYPE_CONSTANT.DATE.has(columnType) || DATABASE_COLUMN_TYPE_CONSTANT.DATE_TIME.has(columnType) || DATABASE_COLUMN_TYPE_CONSTANT.INSTANT.has(columnType);
	}

	/**
	 * Tells from metadata whether an inner join of a relation finds exactly one row for every row it hangs off, so it neither drops nor repeats one.
	 * That holds for a many-to-one or owning one-to-one join whose join columns are all non-nullable and that a foreign key constraint backs, checked at once (not deferrable), to a target without a soft-delete column, a discriminator or another table type, with no extra condition on the join.
	 * An inverse one-to-one joins on the other side's foreign key, so a row may have no match; it is never such a join.
	 * @param {TTypeOrmJoinAttribute} join - Inner join of a key page or count statement
	 * @returns {boolean} Whether the join cannot change which rows the statement reads
	 */
	private static isUnfilteringInnerJoin(join: TTypeOrmJoinAttribute): boolean {
		const relation: RelationMetadata | undefined = join.relation;

		if (!relation || (!relation.isManyToOne && !relation.isOneToOneOwner) || join.condition || relation.joinColumns.length === 0) {
			return false;
		}

		const target: EntityMetadata = relation.inverseEntityMetadata;

		if (target.tableType !== "regular" || target.discriminatorColumn || target.deleteDateColumn) {
			return false;
		}

		if (relation.joinColumns.some((column: TTypeOrmColumnMetadata): boolean => column.isNullable)) {
			return false;
		}

		// TypeORM registers the foreign key of a relation only when it creates the constraint (`createForeignKeyConstraints` not false).
		return relation.foreignKeys.some((foreignKey: RelationMetadata["foreignKeys"][number]): boolean => foreignKey.deferrable === undefined && foreignKey.columns.length === relation.joinColumns.length && relation.joinColumns.every((column: TTypeOrmColumnMetadata): boolean => foreignKey.columns.includes(column)));
	}

	/**
	 * Tells whether a read takes a pessimistic row lock on a driver whose row lock refuses a row limit, so it must not read through TypeORM's `findOne`.
	 * An optimistic lock checks the version after the read and `dirty_read` takes no row lock, so both keep `findOne`.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {FindOneOptions<E>} options - Find options of the read
	 * @returns {boolean} Whether the read must lock without a row limit
	 */
	private static isUnlimitedRowLock<E extends ObjectLiteral>(repository: Repository<E>, options: FindOneOptions<E>): boolean {
		const mode: string | undefined = options.lock?.mode;

		return (mode === "pessimistic_read" || mode === "pessimistic_write") && DATABASE_DRIVER_TYPE_CONSTANT.ROW_LOCK_REFUSES_ROW_LIMIT.has(repository.manager.dataSource.options.type);
	}

	/**
	 * Drops every join of a key page or count statement that the statement does not need, and keeps the rest as TypeORM built them.
	 * A join stays when the where clause of the read joins it (a relation filter, an authorization scope or a relation condition), when the order joins it and the statement sorts, when it is an inner join that may drop rows, or when a join that stays hangs off it.
	 * Every other join hydrates a relation for the response, eager or requested: a left join, which can only repeat a row of the read entity, read once by the distinct key page and the distinct count, or an inner join whose metadata proves that every row has its one match (`isUnfilteringInnerJoin`). Dropping it changes neither the keys nor the total.
	 * The joins the where clause and the order need are the ones TypeORM itself adds for them on a builder without relations; TypeORM names the join of a relation path the same way whether a relation, a condition or an order adds it, so the names match.
	 * TypeORM 1 internal: the joins sit in `expressionMap.joinAttributes`, and a find option builder keeps no record of which option added a join; no public API removes a join.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {SelectQueryBuilder<ObjectLiteral>} builder - Key page or count builder with the find options of the read applied
	 * @param {FindManyOptions<E>} options - Find options of the read
	 * @param {boolean} isOrdered - Whether the statement sorts by the find order, so the joins of the order stay
	 * @returns {ReadonlySet<string>} Aliases of the joins TypeORM adds for the where clause and, when sorted, the order
	 */
	private static keepNeededJoins<E extends ObjectLiteral>(repository: Repository<E>, builder: SelectQueryBuilder<ObjectLiteral>, options: FindManyOptions<E>, isOrdered: boolean): ReadonlySet<string> {
		// eslint-disable-next-line @elsikora/typescript/naming-convention -- TypeORM owns this fixed FindManyOptions field.
		const neededBuilder: SelectQueryBuilder<E> = this.createBuilder(repository, { loadEagerRelations: false, order: isOrdered ? options.order : undefined, where: options.where, withDeleted: options.withDeleted });
		const neededAliases: Set<string> = new Set<string>(neededBuilder.expressionMap.joinAttributes.map((join: TTypeOrmJoinAttribute): string => join.alias.name));
		const joins: Array<TTypeOrmJoinAttribute> = builder.expressionMap.joinAttributes;
		const joinsByAlias: Map<string, TTypeOrmJoinAttribute> = new Map<string, TTypeOrmJoinAttribute>(joins.map((join: TTypeOrmJoinAttribute): [string, TTypeOrmJoinAttribute] => [join.alias.name, join]));
		const keptAliases: Set<string> = new Set<string>();

		const keep = (join: TTypeOrmJoinAttribute | undefined): void => {
			if (!join || keptAliases.has(join.alias.name)) {
				return;
			}

			keptAliases.add(join.alias.name);
			keep(join.parentAlias === undefined ? undefined : joinsByAlias.get(join.parentAlias));
		};

		for (const join of joins) {
			if (neededAliases.has(join.alias.name) || (join.direction === "INNER" && !this.isUnfilteringInnerJoin(join))) {
				keep(join);
			}
		}

		const droppedAliases: Array<string> = joins.filter((join: TTypeOrmJoinAttribute): boolean => !keptAliases.has(join.alias.name)).map((join: TTypeOrmJoinAttribute): string => join.alias.name);

		builder.expressionMap.joinAttributes = joins.filter((join: TTypeOrmJoinAttribute): boolean => keptAliases.has(join.alias.name));
		// A count of a read that names its selection counts the distinct selected columns, so no selection may name a dropped join.
		builder.expressionMap.selects = builder.expressionMap.selects.filter((select: SelectQueryBuilder<ObjectLiteral>["expressionMap"]["selects"][number]): boolean => !droppedAliases.some((alias: string): boolean => select.selection === alias || select.selection.startsWith(`${alias}.`)));

		return neededAliases;
	}

	/**
	 * Loads one page: the keys first as PostgreSQL text, then the entities of exactly those keys.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository to read from
	 * @param {FindManyOptions<E>} options - Find options of the read
	 * @param {QueryRunner} queryRunner - Query runner of both steps
	 * @returns {Promise<Array<E>>} Entities of the page in page order
	 */
	private static async loadPage<E extends ObjectLiteral>(repository: Repository<E>, options: FindManyOptions<E>, queryRunner: QueryRunner): Promise<Array<E>> {
		const entityBuilder: SelectQueryBuilder<E> | undefined = await this.createPageBuilder(repository, options, queryRunner);

		if (!entityBuilder) {
			return [];
		}

		this.hydrateByKeyText(entityBuilder);

		return entityBuilder.getMany();
	}

	/**
	 * Replaces the column conditions of a where clause, down through its relations and embedded parts.
	 * @param {EntityMetadata} metadata - Metadata of the entity the where clause filters
	 * @param {unknown} where - Where clause or an array of its branches
	 * @param {(column: TTypeOrmColumnMetadata, condition: unknown) => unknown} map - Gives the condition that replaces one of a column
	 * @param {string} [embedPrefix] - Property path of the embedded part the where clause filters
	 * @returns {unknown} The where clause itself when no condition changes, otherwise a copy with the new conditions
	 */
	private static mapConditions(metadata: EntityMetadata, where: unknown, map: (column: TTypeOrmColumnMetadata, condition: unknown) => unknown, embedPrefix?: string): unknown {
		if (Array.isArray(where)) {
			const branches: Array<unknown> = where.map((branch: unknown): unknown => this.mapConditions(metadata, branch, map, embedPrefix));

			return branches.some((branch: unknown, index: number): boolean => branch !== where[index]) ? branches : where;
		}

		if (typeof where !== "object" || where === null || InstanceChecker.isFindOperator(where) || where instanceof Date) {
			return where;
		}

		const mapped: Record<string, unknown> = {};
		let isChanged: boolean = false;

		// TypeORM reads every enumerable key of a where branch, inherited ones included.

		for (const key in where) {
			const condition: unknown = (where as Record<string, unknown>)[key];
			const propertyPath: string = embedPrefix ? `${embedPrefix}.${key}` : key;
			const relation: RelationMetadata | undefined = metadata.findRelationWithPropertyPath(propertyPath);
			const column: TTypeOrmColumnMetadata | undefined = metadata.findColumnWithPropertyPathStrict(propertyPath);
			let mappedCondition: unknown = condition;

			if (relation && typeof condition === "object" && condition !== null && !InstanceChecker.isFindOperator(condition)) {
				mappedCondition = this.mapConditions(relation.inverseEntityMetadata, condition, map);
			} else if (column) {
				mappedCondition = map(column, condition);
			} else if (metadata.findEmbeddedWithPropertyPath(propertyPath)) {
				mappedCondition = this.mapConditions(metadata, condition, map, propertyPath);
			}

			mapped[key] = mappedCondition;
			isChanged ||= mappedCondition !== condition;
		}

		return isChanged ? mapped : where;
	}

	/**
	 * Derives find options that still read every property of the source options, inherited ones included. The overrides are defined, not assigned, because an inherited read-only property of frozen options refuses an assignment.
	 * @template E The entity type
	 * @param {FindManyOptions<E>} options - Source find options
	 * @param {FindManyOptions<E>} overrides - Properties to replace
	 * @returns {FindManyOptions<E>} Derived find options
	 */
	private static override<E extends ObjectLiteral>(options: FindManyOptions<E>, overrides: FindManyOptions<E>): FindManyOptions<E> {
		return Object.create(options, Object.getOwnPropertyDescriptors(overrides)) as FindManyOptions<E>;
	}

	/**
	 * Runs the statement that loads the entities with one named selection of exact UTC text per field and one per primary column, and records the text of each entity in statement order.
	 * TypeORM keeps named selections in the statement that loads the entities, also when it pages a joined read in two steps, and hydrates one entity per primary key in the order its rows first appear (`hydrateByKeyText` makes a timestamptz key count by its text).
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {SelectQueryBuilder<E> | undefined} builder - Builder of the statement that loads the entities, or undefined for an empty page
	 * @param {ReadonlyArray<string>} fields - Property paths of the timestamptz columns to read as text, in order
	 * @returns {Promise<IApiFunctionKeyPageLoaderExactPage<E>>} Entities of the statement and the exact text of their fields, item by item
	 * @throws {Error} When a field is no column, a row has no exact text, two rows of one key disagree, or the rows do not match the entities
	 */
	private static async readExact<E extends ObjectLiteral>(repository: Repository<E>, builder: SelectQueryBuilder<E> | undefined, fields: ReadonlyArray<string>): Promise<IApiFunctionKeyPageLoaderExactPage<E>> {
		const metadata: EntityMetadata = repository.metadata;
		const primaryColumns: Array<TTypeOrmColumnMetadata> = metadata.primaryColumns;

		const fieldColumns: Array<TTypeOrmColumnMetadata> = fields.map((field: string): TTypeOrmColumnMetadata => {
			const column: TTypeOrmColumnMetadata | undefined = metadata.findColumnWithPropertyPath(field);

			if (!column) {
				throw ErrorException(`Exact page of entity "${metadata.name}" has no column for field "${field}"`);
			}

			return column;
		});

		if (!builder) {
			return { items: [], values: [] };
		}

		const column: (databaseName: string) => string = (databaseName: string): string => `${builder.escape(builder.alias)}.${builder.escape(databaseName)}`;

		for (const [index, fieldColumn] of fieldColumns.entries()) {
			builder.addSelect(`to_char(${column(fieldColumn.databaseName)} AT TIME ZONE 'UTC', '${API_CONTROLLER_CURSOR_EXACT_TIMESTAMP_FORMAT}${EXACT_VALUE_ERA_FORMAT}')`, `${EXACT_VALUE_ALIAS_PREFIX}_${index}`);
		}

		for (const [index, primaryColumn] of primaryColumns.entries()) {
			builder.addSelect(column(primaryColumn.databaseName), `${EXACT_KEY_ALIAS_PREFIX}_${index}`);
		}

		const textAliases: ReadonlyMap<number, string> = this.hydrateByKeyText(builder) ?? new Map<number, string>();
		// A timestamptz key counts by its text, as TypeORM now groups it; any other key column by its raw value.
		const keyAliases: Array<string> = primaryColumns.map((_primaryColumn: TTypeOrmColumnMetadata, index: number): string => textAliases.get(index) ?? `${EXACT_KEY_ALIAS_PREFIX}_${String(index)}`);
		const { entities, raw }: { entities: Array<E>; raw: Array<Record<string, unknown>> } = await builder.getRawAndEntities<Record<string, unknown>>();
		const values: Map<string, ReadonlyArray<string>> = new Map<string, ReadonlyArray<string>>();

		for (const row of raw) {
			// TypeORM groups the rows of one entity by the raw key it hydrates, the text of a timestamptz key included, in the order they first appear.
			const key: string = this.createExactKey(keyAliases.map((keyAlias: string): unknown => row[keyAlias]));

			const rowValues: ReadonlyArray<string> = Object.freeze(
				fieldColumns.map((_fieldColumn: TTypeOrmColumnMetadata, index: number): string => {
					const value: unknown = row[`${EXACT_VALUE_ALIAS_PREFIX}_${index}`];

					if (typeof value !== "string") {
						throw ErrorException(`Exact page of entity "${metadata.name}" read no exact text for field "${String(fields[index])}"`);
					}

					// A value before the common era keeps its era suffix, which no cursor token value accepts, so it fails closed only where it must become a cursor.
					return value.endsWith(EXACT_VALUE_COMMON_ERA) ? value.slice(0, -EXACT_VALUE_COMMON_ERA.length) : value;
				}),
			);
			const recordedValues: ReadonlyArray<string> | undefined = values.get(key);

			if (recordedValues?.some((value: string, index: number): boolean => value !== rowValues[index])) {
				throw ErrorException(`Exact page of entity "${metadata.name}" read two rows of one primary key with different exact text`);
			}

			values.set(key, recordedValues ?? rowValues);
		}

		if (values.size !== entities.length) {
			throw ErrorException(`Exact page of entity "${metadata.name}" read ${String(values.size)} primary keys but hydrated ${String(entities.length)} entities`);
		}

		return { items: entities, values: [...values.values()] };
	}

	/**
	 * Reads the keys of one page as database text, and builds the statement that loads their entities by that text.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository to read from
	 * @param {FindManyOptions<E>} options - Find options of the read
	 * @param {QueryRunner} queryRunner - Query runner of both steps
	 * @returns {Promise<IApiFunctionKeyPageLoaderKeyPage<E>>} Count of the page keys and the builder of their entities in page order
	 */
	private static async readKeyPage<E extends ObjectLiteral>(repository: Repository<E>, options: FindManyOptions<E>, queryRunner: QueryRunner): Promise<IApiFunctionKeyPageLoaderKeyPage<E>> {
		const metadata: EntityMetadata = repository.metadata;
		const alias: string = metadata.name;
		const primaryColumns: Array<TTypeOrmColumnMetadata> = metadata.primaryColumns;
		const orders: Array<IApiFunctionKeyPageLoaderOrder> = this.resolveOrders(metadata, options.order);
		// Primary columns break ties in both steps; a column of the entity the find order already sorts keeps that direction.
		const tieBreakerColumns: Array<TTypeOrmColumnMetadata> = primaryColumns.filter((column: TTypeOrmColumnMetadata): boolean => !orders.some((order: IApiFunctionKeyPageLoaderOrder): boolean => order.relations.length === 0 && order.column === column));
		const pageBuilder: SelectQueryBuilder<ObjectLiteral> = repository.manager.createQueryBuilder(queryRunner) as SelectQueryBuilder<ObjectLiteral>;
		const pageColumn: (name: string) => string = (name: string): string => `${pageBuilder.escape(KEY_PAGE_ALIAS)}.${pageBuilder.escape(name)}`;

		pageBuilder
			.from((subQuery: SelectQueryBuilder<ObjectLiteral>): SelectQueryBuilder<ObjectLiteral> => {
				// The find order stays on the key builder so TypeORM joins the relations an order names; the outer statement sorts, so the subquery's own sort goes.
				const keyBuilder: SelectQueryBuilder<ObjectLiteral> = subQuery
					.from(metadata.target, alias)
					.setFindOptions(this.withOwnConditions(metadata, this.override(options, { skip: undefined, take: undefined })))
					.orderBy();
				const entityColumn: (column: TTypeOrmColumnMetadata, columnAlias?: string) => string = (column: TTypeOrmColumnMetadata, columnAlias: string = alias): string => `${keyBuilder.escape(columnAlias)}.${keyBuilder.escape(column.databaseName)}`;
				const neededAliases: ReadonlySet<string> = this.keepNeededJoins(repository, keyBuilder, options, true);

				keyBuilder.select([]);

				for (const [index, column] of primaryColumns.entries()) {
					keyBuilder.addSelect(`${entityColumn(column)}::text`, `key_${index}`).addSelect(entityColumn(column), `primary_${index}`);
				}

				for (const [index, order] of orders.entries()) {
					keyBuilder.addSelect(entityColumn(order.column, this.findOrderAlias(keyBuilder, order, neededAliases)), `order_${index}`);
				}

				return keyBuilder;
			}, KEY_PAGE_ALIAS)
			.select([])
			.distinct(true);

		for (const [index] of primaryColumns.entries()) {
			pageBuilder.addSelect(pageColumn(`key_${index}`), `key_${index}`).addSelect(pageColumn(`primary_${index}`), `primary_${index}`);
		}

		for (const [index, order] of orders.entries()) {
			pageBuilder.addSelect(pageColumn(`order_${index}`), `order_${index}`).addOrderBy(pageColumn(`order_${index}`), order.direction, order.nulls);
		}

		for (const column of tieBreakerColumns) {
			pageBuilder.addOrderBy(pageColumn(`primary_${primaryColumns.indexOf(column)}`), "ASC");
		}

		const keyRows: Array<Record<string, unknown>> = await pageBuilder.offset(options.skip).limit(options.take).getRawMany<Record<string, unknown>>();

		if (keyRows.length === 0) {
			return { builder: undefined, keyCount: 0 };
		}

		const entityBuilder: SelectQueryBuilder<E> = this.createBuilder(repository, this.override(options, { skip: undefined, take: undefined }), queryRunner);
		const parameters: Record<string, string> = {};

		const keyConditions: Array<string> = keyRows.map((keyRow: Record<string, unknown>, rowIndex: number): string => {
			const columnConditions: Array<string> = primaryColumns.map((column: TTypeOrmColumnMetadata, columnIndex: number): string => {
				const parameterName: string = `${KEY_PAGE_PARAMETER_PREFIX}_${rowIndex}_${columnIndex}`;
				parameters[parameterName] = String(keyRow[`key_${columnIndex}`]);

				return `${entityBuilder.escape(alias)}.${entityBuilder.escape(column.databaseName)} = :${parameterName}`;
			});

			return `(${columnConditions.join(" AND ")})`;
		});

		entityBuilder.andWhere(`(${keyConditions.join(" OR ")})`, parameters);

		for (const column of tieBreakerColumns) {
			entityBuilder.addOrderBy(`${alias}.${column.propertyPath}`, "ASC");
		}

		return { builder: entityBuilder, keyCount: keyRows.length };
	}

	/**
	 * Reads the total of a list from its page, by the rule TypeORM skips the count of `getManyAndCount` with: a page that is not full ends the list, unless an offset may have passed its end.
	 * @template E The entity type
	 * @param {FindManyOptions<E>} options - Find options of the read
	 * @param {number} itemCount - Count of entities on the page
	 * @returns {number | undefined} Count of all matching entities, or undefined when the page does not show it
	 */
	private static readShownTotal<E extends ObjectLiteral>(options: FindManyOptions<E>, itemCount: number): number | undefined {
		const skip: number = options.skip ?? 0;
		const isFull: boolean = typeof options.take === "number" && itemCount >= options.take;

		return isFull || (itemCount === 0 && skip > 0) ? undefined : skip + itemCount;
	}

	/**
	 * Resolves the find order into the columns the key page sorts by, the way TypeORM reads it: columns of the entity and its embedded parts, and columns at the end of to-one relation paths.
	 * A to-one relation holds at most one row for a row of the entity, so its join repeats no key and its value is one sort value per key.
	 * @param {EntityMetadata} metadata - Metadata of the entity of this level
	 * @param {unknown} order - Find order or a part of it
	 * @param {string} [embedPrefix] - Property path of the embedded part of this level
	 * @param {ReadonlyArray<RelationMetadata>} [relations] - To-one relations from the read entity to this level
	 * @param {string} [rootName] - Name of the read entity, named in the error
	 * @returns {Array<IApiFunctionKeyPageLoaderOrder>} Ordered columns
	 * @throws {Error} When the order passes a to-many relation, which holds several values for one key
	 */
	private static resolveOrders(metadata: EntityMetadata, order: unknown, embedPrefix?: string, relations: ReadonlyArray<RelationMetadata> = [], rootName: string = metadata.name): Array<IApiFunctionKeyPageLoaderOrder> {
		const orders: Array<IApiFunctionKeyPageLoaderOrder> = [];

		if (typeof order !== "object" || order === null) {
			return orders;
		}

		for (const [key, value] of Object.entries(order as Record<string, unknown>)) {
			if (value === undefined) {
				continue;
			}

			const propertyPath: string = embedPrefix ? `${embedPrefix}.${key}` : key;
			const column: TTypeOrmColumnMetadata | undefined = metadata.findColumnWithPropertyPathStrict(propertyPath);

			if (column) {
				const direction: unknown = typeof value === "object" && value !== null ? (value as { direction?: unknown }).direction : value;
				const nulls: unknown = typeof value === "object" && value !== null ? (value as { nulls?: unknown }).nulls : undefined;
				const normalizedNulls: string | undefined = typeof nulls === "string" ? nulls.toLowerCase() : undefined;

				orders.push({
					column,
					direction: direction === "DESC" || direction === "desc" || direction === -1 ? "DESC" : "ASC",
					...(normalizedNulls === "first" ? { nulls: "NULLS FIRST" } : {}),
					...(normalizedNulls === "last" ? { nulls: "NULLS LAST" } : {}),
					relations,
				});

				continue;
			}

			if (metadata.findEmbeddedWithPropertyPath(propertyPath)) {
				orders.push(...this.resolveOrders(metadata, value, propertyPath, relations, rootName));

				continue;
			}

			const relation: RelationMetadata | undefined = metadata.findRelationWithPropertyPath(propertyPath);
			const relationPath: string = [...relations.map((pathRelation: RelationMetadata): string => pathRelation.propertyPath), propertyPath].join(".");

			if (relation && (relation.isManyToOne || relation.isOneToOne)) {
				orders.push(...this.resolveOrders(relation.inverseEntityMetadata, value, undefined, [...relations, relation], rootName));

				continue;
			}

			const message: string = relation
				? `Paged read of entity "${rootName}" cannot order by to-many relation path "${relationPath}": a to-many relation holds several values for one row of the page, so a paged read of an entity with a temporal primary key, or of an entity that joins a key stored below the millisecond, orders only by its own columns and to-one relation paths`
				: `Paged read of entity "${rootName}" cannot order by "${relationPath}", which names no column or relation`;

			LoggerUtility.getLogger("ApiFunctionKeyPageLoader").error(message);

			throw ErrorException(message);
		}

		return orders;
	}

	/**
	 * Gives find options their own copy of every find operator of the where clause.
	 * TypeORM transforms the operands of a column with a `transformer`, and types those of SQL Server, inside the operator the where clause holds. A read that builds several statements from one where clause would so transform an operand once per statement; with its own copies, each statement transforms the operands the caller gave exactly once.
	 * @template O The find options type
	 * @template E The entity type
	 * @param {EntityMetadata} metadata - Metadata of the entity of the read
	 * @param {O} options - Find options of one statement
	 * @returns {O} The options themselves when the where clause holds no operator, otherwise options that read every other property from them
	 */
	private static withOwnConditions<O extends FindOneOptions<E>, E extends ObjectLiteral>(metadata: EntityMetadata, options: O): O {
		const where: unknown = this.copyConditions(metadata, options.where);

		return where === options.where ? options : (this.override(options, { where: where as FindManyOptions<E>["where"] }) as O);
	}

	/**
	 * Runs every query of a loader read on one query runner, as TypeORM runs a paged read, so replicated reads never mix replicas.
	 * @template E The entity type
	 * @template R The read result type
	 * @param {Repository<E>} repository - Repository to read from
	 * @param {(queryRunner: QueryRunner) => Promise<R>} read - Queries of the read
	 * @returns {Promise<R>} Result of the read
	 */
	private static async withQueryRunner<E extends ObjectLiteral, R>(repository: Repository<E>, read: (queryRunner: QueryRunner) => Promise<R>): Promise<R> {
		const queryRunner: QueryRunner = repository.manager.queryRunner ?? repository.manager.dataSource.createQueryRunner(repository.manager.dataSource.defaultReplicationModeForReads());

		try {
			return await read(queryRunner);
		} finally {
			if (queryRunner !== repository.manager.queryRunner) {
				await queryRunner.release();
			}
		}
	}
}
