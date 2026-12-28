import "reflect-metadata";

import { ApiPropertyDescribe, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType, EApiPropertyNumberType, EApiPropertyStringType } from "../../../src/index";
import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, type Relation } from "typeorm";

const TEXT_DESCRIBE = { exampleValue: "posted", format: EApiPropertyStringType.STRING, maxLength: 32, minLength: 1, pattern: "/^[a-z]+$/", type: EApiPropertyDescribeType.STRING } as const;

@Entity("e2e_partition_accounts")
export class E2ePartitionAccountEntity {
	@PrimaryColumn({ type: "uuid" })
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@Column({ type: "varchar" })
	@ApiPropertyDescribe({ ...TEXT_DESCRIBE, description: "code" })
	public code!: string;
}

// Both partitioned tables are created by E2E_PARTITION_DDL, by UTC day of createdAt, which is part of their keys, as Core's ledger is.
@Entity("e2e_partition_transactions", { synchronize: false })
export class E2ePartitionTransactionEntity {
	@PrimaryColumn({ type: "uuid" })
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@PrimaryColumn({ type: "timestamptz" })
	@ApiPropertyDescribe({ description: "createdAt", format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT, type: EApiPropertyDescribeType.DATE } as never)
	public createdAt!: Date;

	@ApiPropertyDescribe({ description: "account", type: EApiPropertyDescribeType.RELATION })
	@ManyToOne(() => E2ePartitionAccountEntity, { createForeignKeyConstraints: false })
	@JoinColumn({ name: "accountId" })
	public account!: Relation<E2ePartitionAccountEntity>;

	@Column({ type: "varchar" })
	@ApiPropertyDescribe({ ...TEXT_DESCRIBE, description: "state" })
	public state!: string;
}

@Entity("e2e_partition_entries", { synchronize: false })
export class E2ePartitionEntryEntity {
	@PrimaryColumn({ type: "uuid" })
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@PrimaryColumn({ type: "timestamptz" })
	@ApiPropertyDescribe({ description: "createdAt", format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT, type: EApiPropertyDescribeType.DATE } as never)
	public createdAt!: Date;

	@Column({ type: "int" })
	@ApiPropertyDescribe({ description: "amount", exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 1000, minimum: 0, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER })
	public amount!: number;

	// Core's wallet entry: the transaction it belongs to, by both columns of the transaction's key.
	@ApiPropertyDescribe({ description: "transaction", type: EApiPropertyDescribeType.RELATION })
	@ManyToOne(() => E2ePartitionTransactionEntity, { createForeignKeyConstraints: false, nullable: true })
	@JoinColumn([
		{ name: "transactionId", referencedColumnName: "id" },
		{ name: "transactionCreatedAt", referencedColumnName: "createdAt" },
	])
	public transaction?: Relation<E2ePartitionTransactionEntity> | null;

	@Column({ nullable: true, type: "timestamptz" })
	@ApiPropertyDescribe({ description: "transactionCreatedAt", format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.DATE, isNullable: true, type: EApiPropertyDescribeType.DATE } as never)
	public transactionCreatedAt?: Date | null;

	@Column({ nullable: true, type: "uuid" })
	@ApiPropertyDescribe({ description: "transactionId", isNullable: true, type: EApiPropertyDescribeType.UUID } as never)
	public transactionId?: null | string;
}

// The same table read through a required relation, which TypeORM joins with INNER.
@Entity("e2e_partition_entries", { synchronize: false })
export class E2ePartitionRequiredEntryEntity {
	@PrimaryColumn({ type: "uuid" })
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@PrimaryColumn({ type: "timestamptz" })
	@ApiPropertyDescribe({ description: "createdAt", format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT, type: EApiPropertyDescribeType.DATE } as never)
	public createdAt!: Date;

	@ApiPropertyDescribe({ description: "transaction", type: EApiPropertyDescribeType.RELATION })
	@ManyToOne(() => E2ePartitionTransactionEntity, { createForeignKeyConstraints: false, nullable: false })
	@JoinColumn([
		{ name: "transactionId", referencedColumnName: "id" },
		{ name: "transactionCreatedAt", referencedColumnName: "createdAt" },
	])
	public transaction!: Relation<E2ePartitionTransactionEntity>;

	@Column({ type: "timestamptz" })
	@ApiPropertyDescribe({ description: "transactionCreatedAt", format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.DATE, type: EApiPropertyDescribeType.DATE } as never)
	public transactionCreatedAt!: Date;

	@Column({ type: "uuid" })
	@ApiPropertyDescribe({ description: "transactionId", type: EApiPropertyDescribeType.UUID })
	public transactionId!: string;
}

const DAYS: ReadonlyArray<string> = ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"];

export const E2E_PARTITION_DDL: ReadonlyArray<string> = [
	`CREATE TABLE "e2e_partition_transactions" ("id" uuid NOT NULL, "createdAt" timestamptz NOT NULL, "accountId" uuid NOT NULL, "state" varchar NOT NULL, PRIMARY KEY ("id", "createdAt")) PARTITION BY RANGE ("createdAt")`,
	`CREATE TABLE "e2e_partition_entries" ("id" uuid NOT NULL, "createdAt" timestamptz NOT NULL, "amount" int NOT NULL, "transactionId" uuid, "transactionCreatedAt" timestamptz, PRIMARY KEY ("id", "createdAt")) PARTITION BY RANGE ("createdAt")`,
	...["e2e_partition_transactions", "e2e_partition_entries"].flatMap((table: string): Array<string> => [1, 2, 3].map((day: number): string => `CREATE TABLE "${table}_d${String(day)}" PARTITION OF "${table}" FOR VALUES FROM ('${String(DAYS[day - 1])}T00:00:00Z') TO ('${String(DAYS[day])}T00:00:00Z')`)),
];
