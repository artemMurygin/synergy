import type { MyDepartmentOption, OrgDepartmentNode, OrgDepartmentRef } from './org-structure-view';

/** Variants of "my department": roots of the headed subtrees, or the own department when nothing is headed. */
export class MyDepartmentOptions {
    private constructor(
        readonly isHead: boolean,
        readonly options: readonly MyDepartmentOption[],
    ) {
        Object.freeze(this);
    }

    static of(
        nodes: readonly OrgDepartmentNode[],
        ownDepartment: OrgDepartmentRef | null,
    ): MyDepartmentOptions {
        const byId = new Map(nodes.map((node) => [node.id, node]));
        const children = new Map<string, OrgDepartmentNode[]>();
        for (const node of nodes) {
            if (node.parentId === null) continue;
            children.set(node.parentId, [...(children.get(node.parentId) ?? []), node]);
        }
        const roots = nodes
            .filter((node) => node.isHeaded && isRoot(node, byId))
            .sort(byNameThenId);
        if (roots.length === 0) {
            const own = ownDepartment;
            const options =
                own === null
                    ? []
                    : [
                          {
                              departmentId: own.id,
                              name: own.name,
                              departmentIds: [own.id],
                              departmentNames: [own.name],
                          },
                      ];
            return new MyDepartmentOptions(false, options);
        }
        return new MyDepartmentOptions(
            true,
            roots.map((root) => toOption(root, children)),
        );
    }
}

function byNameThenId(a: OrgDepartmentNode, b: OrgDepartmentNode): number {
    return a.name.localeCompare(b.name, 'ru') || a.id.localeCompare(b.id);
}

/** A headed node is a root when no headed department is above it; on a cycle the smallest headed id is the root. */
function isRoot(node: OrgDepartmentNode, byId: ReadonlyMap<string, OrgDepartmentNode>): boolean {
    const chain = new Set<string>([node.id]);
    let headedAbove = false;
    let current = node.parentId === null ? undefined : byId.get(node.parentId);
    while (current !== undefined) {
        if (current.id === node.id) return smallestHeadedOnCycle(chain, byId) === node.id;
        if (chain.has(current.id)) break;
        if (current.isHeaded) headedAbove = true;
        chain.add(current.id);
        current = current.parentId === null ? undefined : byId.get(current.parentId);
    }
    return !headedAbove;
}

function smallestHeadedOnCycle(
    cycle: ReadonlySet<string>,
    byId: ReadonlyMap<string, OrgDepartmentNode>,
): string | undefined {
    return [...cycle]
        .filter((id) => byId.get(id)?.isHeaded === true)
        .sort((a, b) => a.localeCompare(b))[0];
}

function toOption(
    root: OrgDepartmentNode,
    children: ReadonlyMap<string, OrgDepartmentNode[]>,
): MyDepartmentOption {
    const seen = new Set<string>([root.id]);
    const ordered: OrgDepartmentNode[] = [root];
    for (const current of ordered) {
        for (const child of [...(children.get(current.id) ?? [])].sort(byNameThenId)) {
            if (seen.has(child.id)) continue;
            seen.add(child.id);
            ordered.push(child);
        }
    }
    return {
        departmentId: root.id,
        name: root.name,
        departmentIds: ordered.map((node) => node.id),
        departmentNames: ordered.map((node) => node.name),
    };
}
