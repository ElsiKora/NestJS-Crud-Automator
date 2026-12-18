import { Column, Entity, ManyToOne, PrimaryColumn } from "typeorm";

@Entity({ name: "key_page_sole_owners" })
export class KeyPageSoleOwnerEntity {
	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@Column({ type: "varchar" })
	public name!: string;
}

// A SQLite ledger keyed by the microsecond, as datetime(6) text, whose rows within one millisecond hydrate to equal keys.
@Entity({ name: "key_page_sole_entries" })
export class KeyPageSoleEntryEntity {
	@PrimaryColumn({ precision: 6, type: "datetime" })
	public createdAt!: Date;

	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@ManyToOne(() => KeyPageSoleOwnerEntity)
	public owner?: KeyPageSoleOwnerEntity;

	@Column({ type: "varchar" })
	public ownerId!: string;
}

// The same ledger with an eager owner, which every read of the entity loads.
@Entity({ name: "key_page_sole_eager_entries" })
export class KeyPageSoleEagerEntryEntity {
	@PrimaryColumn({ precision: 6, type: "datetime" })
	public createdAt!: Date;

	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@ManyToOne(() => KeyPageSoleOwnerEntity, { eager: true })
	public owner?: KeyPageSoleOwnerEntity;

	@Column({ type: "varchar" })
	public ownerId!: string;
}
