import { DeleteDateColumn, Entity, PrimaryColumn } from "typeorm";

// A soft-deletable reference target: TypeORM joins it inner only when a read includes the deleted rows.
@Entity({ name: "key_page_archives" })
export class KeyPageArchiveEntity {
	@DeleteDateColumn({ type: "timestamptz" })
	public deletedAt?: Date | null;

	@PrimaryColumn({ type: "uuid" })
	public id!: string;
}
