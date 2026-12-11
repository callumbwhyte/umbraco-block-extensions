import { css, html, nothing, repeat } from "@umbraco-cms/backoffice/external/lit";
import { UmbLitElement } from "@umbraco-cms/backoffice/lit-element";
import { UMB_BLOCK_ENTRY_CONTEXT, UMB_BLOCK_MANAGER_CONTEXT } from "@umbraco-cms/backoffice/block";
import { UmbDataTypeDetailRepository } from "@umbraco-cms/backoffice/data-type";
import { UmbContentPickerDynamicRootRepository } from "@umbraco-cms/backoffice/content-picker";
import { UMB_CONTENT_WORKSPACE_CONTEXT } from "@umbraco-cms/backoffice/content";
import { UMB_PARENT_ENTITY_CONTEXT } from "@umbraco-cms/backoffice/entity";
import { UMB_MODAL_CONTEXT, UMB_MODAL_MANAGER_CONTEXT } from "@umbraco-cms/backoffice/modal";
import { UmbVariantId } from "@umbraco-cms/backoffice/variant";
import { UmbDocumentPickerInputContext } from "@umbraco-cms/backoffice/document";
import { UmbMediaPickerInputContext } from "@umbraco-cms/backoffice/media";
import { UmbMemberPickerInputContext } from "@umbraco-cms/backoffice/member";

const PICKER_EDITOR_ALIAS = "Umbraco.MultiNodeTreePicker";

const PICKER_TYPES = {
    content: { entityType: "document", contentEntityType: "document-type", context: UmbDocumentPickerInputContext },
    media: { entityType: "media", contentEntityType: "media-type", context: UmbMediaPickerInputContext },
    member: { entityType: "member", contentEntityType: "member-type", context: UmbMemberPickerInputContext }
};

/**
 * Renders a block containing a Multi Node Tree Picker as the picked items, opening the picker itself
 * (rather than the block workspace) when clicked.
 * @element our-umbraco-picker-block
 */
export class PickerBlockElement extends UmbLitElement {

    static properties = {
        content: { attribute: false },
        readonly: { type: Boolean },
        _items: { state: true },
        _name: { state: true },
        _icon: { state: true },
        _active: { state: true }
    };

    #manager;
    #entry;
    #workspace;
    #picker;
    #initialised = false;

    constructor() {
        super();

        this._items = [];

        this.consumeContext(UMB_BLOCK_MANAGER_CONTEXT, (manager) => {
            this.#manager = manager;
            this.#init();
        });

        this.consumeContext(UMB_BLOCK_ENTRY_CONTEXT, (entry) => {
            this.#entry = entry;
            this.observe(entry?.name, (name) => (this._name = name), "observeName");
            this.observe(entry?.contentElementTypeIcon, (icon) => (this._icon = icon), "observeIcon");
            this.#init();
        });
    }

    updated(changedProperties) {
        super.updated(changedProperties);

        if (changedProperties.has("content")) {
            this.#syncSelection();
        }
    }

    async #init() {
        if (!this.#manager || !this.#entry || this.#initialised) {
            return;
        }

        this.#initialised = true;

        await this.#manager.contentTypesLoaded;

        const contentTypeKey = this.#entry.getContent()?.contentTypeKey;

        const structure = contentTypeKey ? this.#manager.getStructure(contentTypeKey) : undefined;

        if (!structure) {
            return;
        }

        // find the first MultiNodeTreePicker property
        const property = await this.#getPickerProperty(structure);

        if (!property) {
            console.warn(`Picker block "${structure.getOwnerContentTypeAlias?.() ?? contentTypeKey}" has no ${PICKER_EDITOR_ALIAS} property.`);
            return;
        }

        // the document (or other content) being edited, skipping past any block workspaces
        this.#workspace = await this.getContext(UMB_CONTENT_WORKSPACE_CONTEXT, { passContextAliasMatches: true }).catch(() => undefined);

        const config = (alias) => property.dataType.values?.find((x) => x.alias === alias)?.value;

        const startNode = config("startNode");

        const type = PICKER_TYPES[startNode?.type ?? "content"] ?? PICKER_TYPES.content;

        const context = new type.context(this);

        context.min = parseNumber(config("minNumber"), 0);
        context.max = parseNumber(config("maxNumber"), Infinity);

        this.observe(context.selectedItems, (items) => (this._items = items), "observeSelectedItems");

        this.#picker = {
            context,
            type,
            property,
            startNode: await this.#getStartNode(startNode, type),
            allowedContentTypes: config("filter")?.split(",").filter(Boolean).map((unique) => ({ unique, entityType: type.contentEntityType }))
        };

        this.#syncSelection();

        // open picker for new blocks
        if (!this.#getValue()?.length && this.#isNew()) {
            // wait for the block catalogue / workspace to close, otherwise the picker is closed with them
            await this.#whenModalsClosed();
            this.#openPicker();
        }
    }

    async #getPickerProperty(structure) {
        const repository = new UmbDataTypeDetailRepository(this);

        for (const property of await structure.getContentTypeProperties()) {
            const { data } = await repository.requestByUnique(property.dataType.unique);

            if (data?.editorAlias === PICKER_EDITOR_ALIAS) {
                return { ...property, dataType: data };
            }
        }
    }

    async #getStartNode(startNode, type) {
        if (startNode?.id) {
            return { unique: startNode.id, entityType: type.entityType };
        }

        if (!startNode?.dynamicRoot) {
            return;
        }

        // resolve dynamic root against the document being edited, as the content picker property editor does
        const unique = this.#workspace?.getIsNew?.() === true ? null : (this.#workspace?.getUnique() ?? null);

        const parentContext = await this.getContext(UMB_PARENT_ENTITY_CONTEXT).catch(() => undefined);

        const parent = await this.observe(parentContext?.parent, () => {})?.asPromise();

        const roots = await new UmbContentPickerDynamicRootRepository(this).requestRoot(startNode.dynamicRoot, unique, parent?.unique ?? null);

        return roots?.length ? { unique: roots[0], entityType: type.entityType } : undefined;
    }

    #isNew() {
        // blocks not yet saved to the document were added during this editing session
        const persisted = this.#workspace?.getPersistedData?.();

        return !persisted || !JSON.stringify(persisted).includes(this.#entry.getContentKey());
    }

    async #whenModalsClosed() {
        const modalManager = await this.getContext(UMB_MODAL_MANAGER_CONTEXT);

        // the modal this block editor is rendered in, if any
        const modal = await this.getContext(UMB_MODAL_CONTEXT).catch(() => undefined);

        await new Promise((resolve) => {
            this.observe(modalManager?.modals, (modals) => {
                if (!modals?.length || modals[modals.length - 1] === modal) {
                    this.removeUmbControllerByAlias("observeModals");
                    resolve();
                }
            }, "observeModals");
        });
    }

    #getValue() {
        return this.content?.[this.#picker?.property.alias];
    }

    #syncSelection() {
        this.#picker?.context.setSelection(this.#getValue()?.map((x) => x.unique) ?? []);
    }

    #setValue(value) {
        const { property } = this.#picker;

        const content = this.#manager.getContentOf(this.#entry.getContentKey());

        const variantId = (this.#manager.getVariantId() ?? UmbVariantId.CreateInvariant()).toVariant(property.variesByCulture, property.variesBySegment);

        const entry = { editorAlias: PICKER_EDITOR_ALIAS, alias: property.alias, ...variantId.toObject(), value };

        const values = [...(content.values ?? [])];

        const index = values.findIndex((x) => x.alias === property.alias && variantId.compare(x));

        if (index > -1) {
            values[index] = entry;
        } else {
            values.push(entry);
        }

        // the block manager pushes content changes back to the block editor's property value
        this.#manager.setOneContent({ ...content, values });
    }

    async #openPicker() {
        if (this.readonly || this._active || !this.#picker) {
            return;
        }

        const { context, type, startNode, allowedContentTypes } = this.#picker;

        // set active state
        this._active = true;

        try {
            // resolves once the picker is closed, updating the context selection if submitted
            await context.openPicker({ hideTreeRoot: true, startNode }, { allowedContentTypes });

            const selection = context.getSelection();

            // remove empty block
            if (!selection.length) {
                this.#entry.delete();
                return;
            }

            this.#setValue(selection.map((unique) => ({ type: type.entityType, unique })));
        } finally {
            // reset active state
            this._active = false;
        }
    }

    #onKeyDown(event) {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            this.#openPicker();
        }
    }

    render() {
        return html`
            <div
                id="picker"
                role="button"
                tabindex=${this.readonly ? "-1" : "0"}
                aria-label=${this._name ?? ""}
                ?active=${this._active}
                ?readonly=${this.readonly}
                @click=${this.#openPicker}
                @keydown=${this.#onKeyDown}>
                ${this._items.length ? this.#renderItems() : this.#renderEmpty()}
            </div>
        `;
    }

    #renderItems() {
        return html`
            <uui-ref-list>
                ${repeat(this._items, (item) => item.unique, (item) => html`<umb-entity-item-ref .item=${item} readonly standalone></umb-entity-item-ref>`)}
            </uui-ref-list>
        `;
    }

    #renderEmpty() {
        return html`
            <uui-ref-node standalone readonly name=${this._name ?? nothing}>
                <umb-icon slot="icon" name=${this._icon ?? nothing}></umb-icon>
            </uui-ref-node>
        `;
    }

    static styles = css`
        :host {
            display: block;
        }

        #picker {
            display: block;
            min-height: var(--uui-size-16);
            cursor: pointer;
            border-radius: var(--uui-border-radius);
            outline: none;
        }

        #picker:focus-visible {
            outline: 2px solid var(--uui-color-focus);
        }

        #picker[readonly] {
            cursor: default;
        }

        #picker[active] {
            opacity: 0.6;
        }

        #picker > * {
            pointer-events: none;
        }
    `;
}

function parseNumber(value, fallback) {
    const number = Number(value);
    return !isNaN(number) && number > 0 ? number : fallback;
}

customElements.define("our-umbraco-picker-block", PickerBlockElement);

export { PickerBlockElement as element };

export default PickerBlockElement;
