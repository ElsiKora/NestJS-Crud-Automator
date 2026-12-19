import { ChildEntity } from "typeorm";

import { KeyPagePartyEntity } from "./key-page-party.entity";

// A single-table child, which shares its table with every other kind of party.
@ChildEntity("agent")
export class KeyPageAgentEntity extends KeyPagePartyEntity {}
