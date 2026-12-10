import { ReferenceUpdateManager } from "../../change-manager/index.js";
import { describe, test, expect } from "vitest";
import { CoreConfig, FREON, type FreEnvironment } from "../../environment/index.js"
import { FreNodeReference, type FreNamedNode, type FreNode } from "../../ast/index.js"
import {
    Calculator,
    type CalculatorModel,
    type InputField,
    InputFieldReference,
    OutputField,
    initializeLanguage,
} from "./reference-change-model/internal.js"
import { ModelCreator } from "./ModelCreator.js";

/** Looks a name up among the input fields of the reference's own unit, like a nearest-namespace search. */
const unitScoper = {
    resolvePathName(ref: FreNodeReference<FreNamedNode>): FreNamedNode | undefined {
        let node: FreNode | undefined = ref.freOwner()
        while (node && !(node instanceof Calculator)) node = node.freOwner()
        return node?.inputFields.find((field) => field.name === ref.name)
    },
}

function initializeWithScoper(): void {
    CoreConfig.initialize({ scoper: unitScoper } as unknown as FreEnvironment, null)
    initializeLanguage();
    ReferenceUpdateManager.getInstance()
}

/**
 * In ModelCreator.createModelWithClashingNames, unit1 and unit2 both have an input field "x".
 * unit2's first output field refers to unit1's "x"; looking "x" up by name from unit2 finds unit2's own.
 */
function clashingModel(): { model: CalculatorModel; field1: InputField; field2: InputField; ref: FreNodeReference<InputField> } {
    const model = ModelCreator.createModelWithClashingNames();
    const field1 = model.calc[0].inputFields[0];
    const field2 = model.calc[1].inputFields[0];
    const ref = (model.calc[1].outputFields[0].expression as InputFieldReference).field;
    return { model, field1, field2, ref };
}

/** What a reference looks like after loading from LionWeb: a name, a target id, and no cached node. */
function asLoaded(ref: FreNodeReference<InputField>, target: InputField): void {
    FREON.astChanger.change(() => {
        ;(ref as unknown as { _FRE_referred: unknown })._FRE_referred = null
        ref.lionWeb = { reference: target.freId(), resolveInfo: target.name }
    })
}

/** Adds an output field holding a copy of `ref` to unit2, where looking its name up finds unit2's own field. */
function copyIntoUnit2(model: CalculatorModel, ref: FreNodeReference<InputField>): FreNodeReference<InputField> {
    const copy = ref.copy<InputField>()
    FREON.astChanger.change(() => {
        model.calc[1].outputFields.push(OutputField.create({ expression: InputFieldReference.create({ field: copy }) }))
    })
    return copy
}

describe("A copied reference keeps its target", () => {
    initializeWithScoper()

    test(" when the original holds the node and another node has the same name", () => {
        const { model, field1, ref } = clashingModel();
        expect(ref.referred).toBe(field1);

        const copy = copyIntoUnit2(model, ref);

        expect(copy.referred).toBe(field1);
        expect(copy.name).toBe("x");
    })

    test(" when the original was loaded with a target id and another node has the same name", () => {
        const { model, field1, ref } = clashingModel();
        asLoaded(ref, field1);
        expect(ref.referred).toBe(field1);

        const copy = copyIntoUnit2(model, ref);

        expect(copy.referred).toBe(field1);
    })

    test(" and falls back to the name when its target is no longer in the model", () => {
        const { model, field1, field2, ref } = clashingModel();
        asLoaded(ref, field1);
        FREON.astChanger.change(() => {
            model.calc[0].inputFields.splice(0, 1)
        })

        const copy = copyIntoUnit2(model, ref);

        expect(copy.referred).toBe(field2);
    })

    test(" a reference made from LionWeb resolves by its target id", () => {
        const { model, field1 } = clashingModel();
        const loaded = FreNodeReference.createFromLionWeb<InputField>("x", field1.freId(), "InputField")
        FREON.astChanger.change(() => {
            model.calc[1].outputFields.push(OutputField.create({ expression: InputFieldReference.create({ field: loaded }) }))
        })

        expect(loaded.referred).toBe(field1);
        expect(loaded.name).toBe("x");
    })
})

describe("Setting a reference's name looks it up by that name", () => {
    initializeWithScoper()

    test(" instead of keeping the target id it was loaded with", () => {
        const { field1, field2, ref } = clashingModel();
        asLoaded(ref, field1);
        expect(ref.referred).toBe(field1);

        FREON.astChanger.change(() => {
            ref.name = "x"
        })

        expect(ref.referred).toBe(field2);
    })

    test(" so emptying it leaves it pointing at nothing", () => {
        const { field1, ref } = clashingModel();
        asLoaded(ref, field1);

        FREON.astChanger.change(() => {
            ref.name = ""
        })

        expect(ref.referred).toBeFalsy();
    })

    test(" and so does setting its pathname", () => {
        const { field1, field2, ref } = clashingModel();
        asLoaded(ref, field1);

        FREON.astChanger.change(() => {
            ref.pathname = ["x"]
        })

        expect(ref.referred).toBe(field2);
    })
})
