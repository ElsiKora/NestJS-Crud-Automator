import "reflect-metadata";

import type { Relation } from "typeorm";

import { ApiPropertyDescribe, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType, EApiPropertyStringType } from "../../../src/index";
import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryColumn } from "typeorm";

import { E2eMsKeyAccountEntity } from "./account.entity";

/**
 * Creates a Core-style ledger keyed by (id, createdAt timestamptz), which PostgreSQL stores to the microsecond, with a lazily loaded account, and the batch that holds its rows through a one-to-many relation.
 * @param {string} table - Table name of the ledger; the batch table adds `_batches`
 * @param {boolean} isSynchronized - Whether TypeORM creates the ledger table; a day-partitioned table is created by SQL
 * @returns {{ batch: new () => object; ledger: new () => object }} The batch and ledger entity classes
 */
export const createMsKeyLedgerEntities = (table: string, isSynchronized: boolean): { batch: new () => object; ledger: new () => object } => {
	const entityName = (name: string): string => `${name.replaceAll(/(?:^|_)(?<letter>[a-z])/gu, (_match: string, letter: string): string => letter.toUpperCase())}Entity`;

	@Entity({ name: `${table}_batches` })
	class E2eMsKeyBatchEntity {
		@ApiPropertyDescribe({ description: "entries", type: EApiPropertyDescribeType.RELATION })
		@OneToMany(() => E2eMsKeyLedgerEntity, (ledger: E2eMsKeyLedgerEntity): E2eMsKeyBatchEntity => ledger.batch)
		public entries!: Relation<Array<E2eMsKeyLedgerEntity>>;

		@PrimaryColumn({ type: "varchar" })
		@ApiPropertyDescribe({ description: "id", exampleValue: "B1", format: EApiPropertyStringType.STRING, maxLength: 8, minLength: 1, pattern: "/^[A-Z0-9]+$/", type: EApiPropertyDescribeType.STRING })
		public id!: string;
	}

	@Entity({ name: table, synchronize: isSynchronized })
	class E2eMsKeyLedgerEntity {
		@ApiPropertyDescribe({ description: "account", type: EApiPropertyDescribeType.RELATION })
		@JoinColumn({ name: "accountId" })
		@ManyToOne(() => E2eMsKeyAccountEntity, { createForeignKeyConstraints: false })
		public account!: Relation<E2eMsKeyAccountEntity>;

		@JoinColumn({ name: "batchId" })
		@ManyToOne(() => E2eMsKeyBatchEntity, (batch: E2eMsKeyBatchEntity): Array<E2eMsKeyLedgerEntity> => batch.entries, { createForeignKeyConstraints: false })
		public batch!: Relation<E2eMsKeyBatchEntity>;

		@PrimaryColumn({ type: "timestamptz" })
		@ApiPropertyDescribe({ format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT, type: EApiPropertyDescribeType.DATE })
		public createdAt!: Date;

		@PrimaryColumn({ type: "varchar" })
		@ApiPropertyDescribe({ description: "id", exampleValue: "X", format: EApiPropertyStringType.STRING, maxLength: 8, minLength: 1, pattern: "/^[A-Z0-9]+$/", type: EApiPropertyDescribeType.STRING })
		public id!: string;

		// Names the row in a response, which publishes createdAt by its millisecond.
		@Column({ type: "varchar" })
		@ApiPropertyDescribe({ description: "name", exampleValue: "P1", format: EApiPropertyStringType.STRING, maxLength: 8, minLength: 1, pattern: "/^[A-Z0-9]+$/", type: EApiPropertyDescribeType.STRING })
		public name!: string;
	}

	Object.defineProperty(E2eMsKeyLedgerEntity, "name", { value: entityName(table) });
	Object.defineProperty(E2eMsKeyBatchEntity, "name", { value: entityName(`${table}_batches`) });

	return { batch: E2eMsKeyBatchEntity, ledger: E2eMsKeyLedgerEntity };
};
