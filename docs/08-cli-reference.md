# CLI reference: implemented vs planned

## Shipped bootstrap commands

```bash
bash scripts/clone-references.sh --minimal     # or --all
bash scripts/init.sh                           # SDK + npm + template + model generation
bash scripts/verify.sh                         # Python tests + MSBuild + TS build
bash scripts/run-demo.sh                       # React + .NET project catalog demo
bash scripts/new-generated-app.sh crm          # CleanArchitecture starter (not full compiler)
bash scripts/link-project.sh OWNER/REPO slug   # existing repo clone/link
python3 scripts/modelctl.py init-project sales
python3 scripts/modelctl.py add-entity sales Customer
python3 scripts/modelctl.py add-field sales Customer Name string --required
python3 scripts/modelctl.py add-enum sales CustomerStatus New Active
python3 scripts/modelctl.py add-field sales Customer Status CustomerStatus --required
python3 scripts/modelctl.py show sales
dotnet msbuild BusinessForge.Build.proj -t:GenerateModels
dotnet msbuild BusinessForge.Build.proj -t:FullBuild
bash scripts/task-status.sh summary
bash scripts/task-status.sh list --phase P1
bash scripts/task-status.sh set B-01 IN_PROGRESS
bash scripts/github-init.sh OWNER/businessforge
bash scripts/git-push-main.sh BF-CORE-000001 'Bootstrap source'
```

## Proposed product CLI (NOT SHIPPED)
`businessforge project create`, `project import`, `validate`, `generate`, `diff`, `build`, `test --mode simulation|unit|integration|e2e|regression`, `demo --profile demo`, `apply`, `status`, `graph`, `package`.

## `.NET + frontend` contract
A manifest is source-of-truth. ModelGen writes deterministic backend C# and frontend TS types, and MSBuild target runs before build. Full generation of EF database, API clients, React forms and rule tests is separate work in the roadmap.


## Application factory CLI

The current Python CLI is dependency-free and wraps the generator and pinned local toolchain.

~~~bash
python3 scripts/businessforge_cli.py projects list
python3 scripts/businessforge_cli.py projects create --slug demo --name "Demo App"
python3 scripts/businessforge_cli.py projects import ./manifest.json
python3 scripts/businessforge_cli.py generate business/projects/crm.json --output /tmp/crm --verify
python3 scripts/businessforge_cli.py diff /tmp/crm-v1 /tmp/crm-v2
python3 scripts/businessforge_cli.py apply /tmp/crm-v2 /tmp/crm-export --expected-inventory-sha256 <sha256>
python3 scripts/businessforge_cli.py build /tmp/crm-export
python3 scripts/businessforge_cli.py test /tmp/crm-export
~~~

**apply** verifies the source-inventory digest and every owned file, then publishes only to a new directory. It never overwrites an existing target. It is not an in-place incremental apply command.

**projects import** currently accepts a BusinessForge v1 manifest JSON file and preserves its bytes. It does not reverse-engineer arbitrary C#/EF/OpenAPI repositories into a manifest.

**test** returns a failure when the generated app has no test project. A starter without tests is not counted as tested.
