// What the spell and feat filters offer, in one answer (the Worker had an endpoint for each).
import type { SQL } from "bun";

export interface Named {
    id: string;
    name: string;
}

export interface RuleLookups {
    classes: Named[];
    schools: Named[];
    subschools: Named[];
    /** Each domain with the subdomains taken from it. */
    domains: (Named & { subdomains: Named[] })[];
    bloodlines: Named[];
    patrons: Named[];
    mysteries: Named[];
    disciplines: Named[];
    descriptors: string[];
    featTypes: string[];
    counts: { spells: number; feats: number };
}

export async function ruleLookups(db: SQL): Promise<RuleLookups> {
    const named = (table: string) => db<Named[]>`select id, name from ${db(table)} order by name`;
    const [
        classes,
        schools,
        subschools,
        domains,
        bloodlines,
        patrons,
        mysteries,
        disciplines,
        descriptors,
        types,
        counts,
    ] = await Promise.all([
        named("classes"),
        named("schools"),
        named("subschools"),
        db<(Named & { subdomains: Named[] })[]>`
                select domains.id, domains.name, coalesce(
                    (select json_agg(json_build_object('id', subdomains.id, 'name', subdomains.name)
                            order by subdomains.name)
                        from domain_subdomains join subdomains on subdomains.id = domain_subdomains.subdomain_id
                        where domain_subdomains.domain_id = domains.id),
                    '[]') as subdomains
                from domains order by domains.name`,
        named("bloodlines"),
        named("patrons"),
        named("mysteries"),
        named("psychic_disciplines"),
        db<{ value: string }[]>`
                select distinct unnest(descriptors) as value from spells order by value`,
        db<{ value: string }[]>`select distinct unnest(types) as value from feats order by value`,
        db<{ spells: number; feats: number }[]>`
                select (select count(*)::int from spells) as spells, (select count(*)::int from feats) as feats`,
    ]);
    return {
        classes: [...classes],
        schools: [...schools],
        subschools: [...subschools],
        domains: [...domains],
        bloodlines: [...bloodlines],
        patrons: [...patrons],
        mysteries: [...mysteries],
        disciplines: [...disciplines],
        descriptors: descriptors.flatMap((row) => (row.value ? [row.value] : [])),
        featTypes: types.flatMap((row) => (row.value ? [row.value] : [])),
        counts: counts[0] ?? { spells: 0, feats: 0 },
    };
}
