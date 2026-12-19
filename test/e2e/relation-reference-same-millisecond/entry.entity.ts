import "reflect-metadata";

import type { Relation } from "typeorm";

import { ApiPropertyDescribe, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType, EApiPropertyStringType } from "../../../src/index";
import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";

import { E2eReferenceMsAccountEntity } from "./account.entity";

/**
 * Creates a ledger entity keyed by (id, createdAt) with a lazily loaded owner, whose instant column type the driver names.
 * @param {string} instantType - Column type of createdAt on the driver
 * @returns {new () => object} The entity class
 */
export const createReferenceMsEntryEntity = (instantType: "datetime" | "timestamptz"): new () => object => {
	@Entity({ name: "e2e_reference_ms_entries" })
	class E2eReferenceMsEntryEntity {
		@ApiPropertyDescribe({ description: "account", type: EApiPropertyDescribeType.RELATION })
		@JoinColumn({ name: "accountId" })
		@ManyToOne(() => E2eReferenceMsAccountEntity)
		public account!: Relation<E2eReferenceMsAccountEntity>;

		@PrimaryColumn({ type: instantType })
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

	return E2eReferenceMsEntryEntity;
};
