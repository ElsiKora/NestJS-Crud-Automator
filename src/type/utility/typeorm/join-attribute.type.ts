import type { ObjectLiteral, SelectQueryBuilder } from "typeorm";

/**
 * A join of a TypeORM query builder, taken from the public `SelectQueryBuilder` instead of a path inside the package.
 * Internal: the typeorm type barrel leaves it out, so the package root does not export it.
 */
export type TTypeOrmJoinAttribute = SelectQueryBuilder<ObjectLiteral>["expressionMap"]["joinAttributes"][number];
