# Business DSL and models

## Schema version 1.0 bootstrap
Manifests live at `business/projects/<slug>.json`, one file per sample project. This initial format is intentionally restricted to type generation and demo features. It is not yet the production IR.

```json
{
  "schemaVersion":"1.0", "project":"sales",
  "types":[{"name":"CustomerStatus","kind":"enum","values":["New","Active"]}],
  "entities":[{"name":"Customer","fields":[
    {"name":"Id","type":"uuid","required":true},
    {"name":"Name","type":"string","required":true},
    {"name":"Status","type":"CustomerStatus","required":true}
  ]}]
}
```

Available primitives: `uuid`, `string`, `int`, `long`, `decimal`, `bool`, `date`, `datetime`. Supported type representations: `enum`, `constants`, `recordStruct`, `class` and `lookup`. Existing `enum/constants` manifests may continue to use `values: string[]`; new contracts can separate stable `id`, serialized `wireValue` and display `label`. Unknown types cause generation to fail.

## B-03 — Status and value representations

The v1 schema keeps the original `values: string[]` shape for existing `enum` and `constants` definitions. Legacy entries normalize to `id = wireValue = label`, preserving existing manifests and generated public values.

New enum/constant definitions may use `members: [{ id, wireValue, label }]`:

- `id` is a stable, non-empty member identity; generated C#/TypeScript member identifiers derive from this ID, never from the mutable label or serialized value.
- `wireValue` is the persisted/API value and must be unique within the type.
- `label` is display text; changing it does not change the serialized wire value.
- C# enum output uses `JsonStringEnumMemberName`; TypeScript exposes a typed wire-value union and label metadata.

Additional type kinds:

| Kind | Manifest contract | Generated representation |
|---|---|---|
| `recordStruct` | `baseType: string/int/uuid` | C# readonly record struct; TypeScript primitive alias |
| `class` | `baseType: string/int/uuid` | C# sealed record class; TypeScript branded primitive |
| `lookup` | `lookupEntityId`, `keyField`, `labelField`, non-empty `seed[]` | Typed key wrapper and catalog in C#/TypeScript |

In schema v1, `lookupEntityId` references an entity name; B-08 introduces stable entity IDs and the corresponding revision adapter. Lookup key fields must resolve to string/int/uuid or a value wrapper backed by one of those types; they must be required and unique or be the entity primary key. The label field must be a required string. Seed IDs and wire values are unique, and integer/UUID keys are type-checked before output is written.

`StatusRepresentationEmitter.Bind(typeDef, symbols)` validates and creates a target-independent `StatusContract`. `Emit(contract, "csharp"|"typescript", generatedName)` emits deterministic source fragments. The binder is shared by manifest semantic validation and ModelGen; it performs no file IO. Database mapping consumes the same contract in D-01. Duplicate wire values, unresolved lookup fields and invalid seed keys fail before any generated file is written.

## Production business feature contract (planned)
A feature is identified by `featureId` and includes version, inputs/outputs, preconditions, validation rules, permission scopes, steps, exceptions, reliability semantics, tests and source mappings. Feature-to-feature calls use stable IDs and typed signatures. A registry validates unknown references and cyclic dependencies. Complex C# is implemented through explicit custom interfaces, not arbitrary code in YAML.

## Consistency
- Project manifests and generated source in `main` are the official source for a released generation.
- Studio drafts have isolated revision IDs and cannot change the official source until apply succeeds.
- Every generated field/feature/test gets a stable ID (not inferred from UI order).
- Generator owns only generated files; custom files are preserved.

## B-01 — Manifest parsing and contract validation

The bootstrap format now has a versioned JSON Schema in `business/schema/project-manifest-v1.schema.json`. The build-time ModelGen tool uses **NJsonSchema 11.6.1 (MIT)** to validate each manifest's structure before generation. Additional BusinessForge-specific semantic checks reject duplicate type/entity/field/feature IDs, unknown field types, invalid identifiers and filename/project mismatches. A new project with `entities: []` is valid.

`dotnet msbuild BusinessForge.Build.proj -t:ValidateBusiness` validates without creating generated artifacts. `GenerateModels` depends on validation, and the generator preflights **all** manifests before writing any output. Contract tests: `tests/schema_contract_smoke.py` (run via `bash scripts/verify.sh`). This validates the existing v1 manifests; producing a full typed Business IR is tracked separately under B-08.


## B-02 — Entities, fields, data types and relationships

B-02 extends the v1 manifest additively; existing v1 projects without `primaryKey` or `relationships` remain valid.

### Entity and field contract

- Every entity has a single primary-key field. `primaryKey` names it; when omitted, it defaults to `Id`. The key must exist and be required. Composite keys are deferred.
- A field retains `name`, `type`, and `required`. `unique` expresses a single-field uniqueness contract.
- Decimal fields may specify `precision` and `scale` together. Precision is 1–38 and scale is 0–precision. This metadata is carried in the business model; database configuration is handled by the later persistence tasks.
- Primitive types: `uuid`, `string`, `short`, `int`, `long`, `byte`, `float`, `double`, `decimal`, `bool`, `date`, `time`, `datetime`, `binary`. C# maps to Guid, CLR numeric/boolean types, DateOnly, TimeOnly, DateTimeOffset and byte[]; TypeScript maps to string/number/boolean/Uint8Array as appropriate.

### Relationship contract

A relationship is declared once in the project-level `relationships` array:

```json
{
  "name": "Orders",
  "from": "Customer",
  "to": "Order",
  "cardinality": "oneToMany",
  "foreignKey": "CustomerId",
  "inverseName": "Customer",
  "onDelete": "restrict"
}
```

| Cardinality | Foreign-key owner | Generated navigation |
|---|---|---|
| `oneToOne` | `to` entity; FK field must be unique | Singular on both sides |
| `oneToMany` | `to` entity | Collection on `from`, singular inverse on `to` |
| `manyToOne` | `from` entity | Singular on `from`, collection inverse on `to` |
| `manyToMany` | Join table | Collections on both sides; requires `joinTable` |

- `foreignKey` must exist on the dependent entity and its storage type must match the principal entity's primary-key storage type.
- `inverseName` is optional. When present, it creates the reverse navigation property.
- `onDelete`: `restrict`, `cascade`, `setNull`, or `noAction`. `setNull` requires an optional FK. Many-to-many relations use a join table and do not accept `onDelete` in this schema version.
- Navigation names cannot collide with scalar fields or other navigation properties. Join-table names must be valid identifiers and unique within a project.
- Relationship validation and C#/TypeScript navigation generation do not create EF Core migrations or apply database changes. Persistence configuration and approval-gated migrations remain separate tasks.

The generator emits both C# navigation properties (`ICollection<T>` or nullable/non-nullable references) and TypeScript arrays/interfaces from this same manifest. `scripts/modelctl.py add-field` supports uniqueness and decimal metadata; `add-relationship` creates relationship declarations. The compiler remains the final semantic validator.
