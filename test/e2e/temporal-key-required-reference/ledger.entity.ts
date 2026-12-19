import "reflect-metadata";

import type { Relation } from "typeorm";

import { ApiPropertyDescribe, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType, EApiPropertyStringType } from "../../../src/index";
import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";

import { E2eRequiredReferenceCurrencyEntity } from "./currency.entity";

/**
 * Creates a Core-style ledger keyed by (id, createdAt timestamptz) with two required references: one a foreign key checks at once, one a deferrable foreign key.
 * TypeORM joins both inner, since their join columns are non-nullable and the target has no soft-delete column.
 * @param {string} table - Table name of the ledger
 * @param {boolean} isSynchronized - Whether TypeORM creates the table; a day-partitioned table is created by SQL
 * @returns {new () => object} The ledger entity class
 */
export const createRequiredReferenceLedgerEntity = (table: string, isSynchronized: boolean): new () => object => {
	@Entity({ name: table, synchronize: isSynchronized })
	class E2eRequiredReferenceLedgerEntity {
		@PrimaryColumn({ type: "timestamptz" })
		@ApiPropertyDescribe({ format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT, type: EApiPropertyDescribeType.DATE })
		public createdAt!: Date;

		@ApiPropertyDescribe({ description: "currency", type: EApiPropertyDescribeType.RELATION })
		@JoinColumn({ name: "currencyId" })
		@ManyToOne(() => E2eRequiredReferenceCurrencyEntity, { nullable: false })
		public currency!: Relation<E2eRequiredReferenceCurrencyEntity>;

		@ApiPropertyDescribe({ description: "settlement currency", type: EApiPropertyDescribeType.RELATION })
		@JoinColumn({ name: "settlementCurrencyId" })
		@ManyToOne(() => E2eRequiredReferenceCurrencyEntity, { deferrable: "INITIALLY DEFERRED", nullable: false })
		public settlementCurrency!: Relation<E2eRequiredReferenceCurrencyEntity>;

		@PrimaryColumn({ type: "varchar" })
		@ApiPropertyDescribe({ description: "id", exampleValue: "X", format: EApiPropertyStringType.STRING, maxLength: 8, minLength: 1, pattern: "/^[A-Z0-9]+$/", type: EApiPropertyDescribeType.STRING })
		public id!: string;

		@Column({ type: "varchar" })
		@ApiPropertyDescribe({ description: "name", exampleValue: "P1", format: EApiPropertyStringType.STRING, maxLength: 8, minLength: 1, pattern: "/^[A-Z0-9]+$/", type: EApiPropertyDescribeType.STRING })
		public name!: string;
	}

	Object.defineProperty(E2eRequiredReferenceLedgerEntity, "name", { value: `${table.replaceAll(/(?:^|_)(?<letter>[a-z])/gu, (_match: string, letter: string): string => letter.toUpperCase())}Entity` });

	return E2eRequiredReferenceLedgerEntity;
};
