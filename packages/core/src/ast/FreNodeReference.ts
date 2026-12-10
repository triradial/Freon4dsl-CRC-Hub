import type { LionWebJsonReferenceTarget } from "@lionweb/json"
import { notNullOrUndefined } from "../util/index.js"
import { qualifiedName, type  FreNamedNode } from './FreNamedNode.js';
import { computed, observable, makeObservable } from "mobx";
import { FREON } from "../environment/index.js"
import { FreLogger } from "../logging/index.js";
import { MobxModelElementImpl } from "./decorators/index.js";
import type { FreParseLocation } from '../reader/index.js';
import { findNode } from "../ast-utils/FindNodes.js";
import { model, modelUnit } from "../ast-utils/AstUtil.js";
import type { FreNode } from "./FreNode.js";

const LOGGER = new FreLogger("FreNodeReference").mute();
/**
 * Class FreNodeReference provides the implementation for a (named) reference in Freon.
 * References can be set with either a referred object, or with a name.
 */
export class FreNodeReference<T extends FreNamedNode> extends MobxModelElementImpl {
    lionWeb: LionWebJsonReferenceTarget | null = null

    public static createFromLionWeb<T extends FreNamedNode>(resolveInfo: string, referredId: string, typeName: string): FreNodeReference<T> {
        const result = new FreNodeReference(null, typeName)
        // Set the name first: setting a name clears the target id.
        result.name = resolveInfo
        result.lionWeb = {
            reference: referredId,
            resolveInfo: resolveInfo
        }
        // console.log(`REFERENCE READ set to [${result.lionWeb.resolveInfo}, ${result.lionWeb.reference}]`)
        result.typeName = typeName
        return result
    }

    /**
     * Returns a new instance which refers to a node named 'name' of type T, or
     * to the node 'name' itself.
     * Param 'typeName' should be equal to T.constructor.name.
     * @param name
     * @param typeName
     */
    public static create<T extends FreNamedNode>(name: string | string[] | T, typeName: string): FreNodeReference<T> {
        const result = new FreNodeReference(null, typeName)
        if (Array.isArray(name)) {
            result.pathname = name
        } else if (typeof name === "string") {
            result.name = name
        } else if (typeof name === "object") {
            result.referred = name
        }
        result.typeName = typeName
        return result
    }

    /**
     * A copy refers to the same node as this reference: it keeps the target id, so a node elsewhere
     * with the same name cannot take its place. When the target is no longer in the model, the copy
     * is looked up by its name, as this reference is.
     */
    public copy<T extends FreNamedNode>(): FreNodeReference<T> {
        const result = FreNodeReference.create<T>(this._FRE_pathname, this.typeName)
        const targetId = this._FRE_referred?.freId() ?? this.lionWeb?.reference
        if (notNullOrUndefined(targetId) && targetId.length > 0) {
            result.lionWeb = { reference: targetId, resolveInfo: this.name ?? null }
        }
        return result
    }

    private _FRE_pathname: string[] = []
    private _FRE_referred: T = null

    // Needed for the scoper to work
    public typeName: string = ""

    public parseLocation: FreParseLocation // if relevant, the location of this element within the source from which it is parsed

    /**
     * The constructor is private, use the create() method
     * to make a new instance.
     * @param referredElement
     * @param typeName
     */
    private constructor(referredElement: T, typeName: string) {
        super()
        this.referred = referredElement
        this.typeName = typeName
        makeObservable<FreNodeReference<T>, "_FRE_pathname" | "_FRE_referred">(this, {
            _FRE_referred: observable,
            _FRE_pathname: observable,
            referred: computed,
            // name: computed,
            // pathname: computed
        })
    }

    // Setting a name or pathname points the reference at whatever that name finds, so the
    // target id it may have been loaded or copied with no longer applies.
    set name(value: string) {
        this._FRE_pathname = [value]
        this._FRE_referred = null
        this.lionWeb = null
    }

    get name(): string {
        return this._FRE_pathname[this._FRE_pathname.length - 1]
    }

    set pathname(value: string[]) {
        this._FRE_pathname = value
        this._FRE_referred = null
        this.lionWeb = null
    }

    get pathname(): string[] {
        const result: string[] = []
        for (const elem of this._FRE_pathname) {
            result.push(elem)
        }
        return result
    }

    pathnameToString(separator: string): string {
        let result: string = ""
        for (let index = 0; index < this._FRE_pathname.length; index++) {
            const str = this._FRE_pathname[index]
            if (index === this._FRE_pathname.length - 1) {
                result += str
            } else {
                result += str + separator
            }
        }
        return result
    }

    get referred(): T {
        LOGGER.log(
            `referred: ${this._FRE_pathname} property ${this.freOwnerDescriptor()?.propertyName} owner ${this.freOwnerDescriptor()?.owner?.freLanguageConcept()}`,
        )
        if (notNullOrUndefined(this._FRE_referred)) {
            return this._FRE_referred
        }
        // Prefer LionWeb target id when present — pathname/name can collide across scopes.
        const referredId = this.lionWeb?.reference
        if (notNullOrUndefined(referredId) && referredId.length > 0) {
            const owner = this.freOwnerDescriptor()?.owner as FreNode | undefined
            if (notNullOrUndefined(owner)) {
                const root: FreNode | null = model(owner) ?? modelUnit(owner)
                if (notNullOrUndefined(root)) {
                    const found = findNode(referredId, root)
                    if (notNullOrUndefined(found)) {
                        return found as T
                    }
                }
            }
        }
        return FREON.environment.scoper.resolvePathName(this) as T
    }

    set referred(referredElement) {
        if (notNullOrUndefined(referredElement)) {
            this._FRE_pathname = qualifiedName(referredElement)
            this.lionWeb = {
                reference: referredElement.freId(),
                resolveInfo: referredElement.name ?? null,
            }
        } else {
            this.lionWeb = null
        }
        this._FRE_referred = referredElement
    }

    /**
     * Points this reference at `referredElement` with an explicit pathname.
     * Unlike assigning `pathname` (which clears `_FRE_referred`) or `referred`
     * (which rebuilds pathname via `qualifiedName`), this keeps both in sync.
     * Needed when the target's name is not yet committed — e.g. during
     * `AstObserver.setPrimitive`, which fires before the new name is written.
     */
    public rebindTo(referredElement: T, pathname: string[]): void {
        this._FRE_pathname = pathname
        this._FRE_referred = referredElement
        if (notNullOrUndefined(referredElement)) {
            this.lionWeb = {
                reference: referredElement.freId(),
                resolveInfo: referredElement.name ?? pathname[pathname.length - 1] ?? null,
            }
        }
    }

    /**
     * Returns true if this reference has the same name as 'toBeMatched'.
     * @param toBeMatched
     */
    match(toBeMatched: Partial<FreNodeReference<T>>): boolean {
        return toBeMatched.name === this.name
    }
}

export function isFreNodeReference(n: object): n is FreNodeReference<FreNamedNode> {
    return n instanceof FreNodeReference 
}
