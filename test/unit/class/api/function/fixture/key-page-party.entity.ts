import { Column, Entity, PrimaryColumn, TableInheritance } from "typeorm";

// The root of a single-table hierarchy whose child is a reference target.
@Entity({ name: "key_page_parties" })
@TableInheritance({ column: { name: "kind", type: "varchar" } })
export class KeyPagePartyEntity {
	@PrimaryColumn({ type: "uuid" })
	public id!: string;

	@Column({ type: "varchar" })
	public kind!: string;
}
