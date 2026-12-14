import {
  css,
  html,
  nothing,
  repeat
} from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import {
  UMB_BLOCK_ENTRY_CONTEXT,
  UMB_BLOCK_MANAGER_CONTEXT
} from '@umbraco-cms/backoffice/block';
import { UMB_CONTENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/content';
import { UmbDataTypeDetailRepository } from '@umbraco-cms/backoffice/data-type';
import { UmbDocumentPickerInputContext } from '@umbraco-cms/backoffice/document';
import { DynamicRootService } from '@umbraco-cms/backoffice/external/backend-api';
import { UmbMediaPickerInputContext } from '@umbraco-cms/backoffice/media';
import { UmbMemberPickerInputContext } from '@umbraco-cms/backoffice/member';
import {
  UMB_MODAL_CONTEXT,
  UMB_MODAL_MANAGER_CONTEXT
} from '@umbraco-cms/backoffice/modal';
import { UMB_LINK_PICKER_MODAL } from '@umbraco-cms/backoffice/multi-url-picker';
import { UmbVariantId } from '@umbraco-cms/backoffice/variant';

const treePickerEditorAlias = 'Umbraco.MultiNodeTreePicker';

const linkPickerEditorAlias = 'Umbraco.MultiUrlPicker';

const pickerTypes = {
  content: {
    entityType: 'document',
    contentTypeEntityType: 'document-type',
    context: UmbDocumentPickerInputContext
  },
  media: {
    entityType: 'media',
    contentTypeEntityType: 'media-type',
    context: UmbMediaPickerInputContext
  },
  member: {
    entityType: 'member',
    contentTypeEntityType: 'member-type',
    context: UmbMemberPickerInputContext
  }
};

export class PickerBlockElement extends UmbLitElement {
  static properties = {
    content: {
      attribute: false
    },
    readonly: {
      type: Boolean
    },
    _items: {
      state: true
    },
    _name: {
      state: true
    },
    _icon: {
      state: true
    },
    _active: {
      state: true
    }
  };

  #manager;

  #entry;

  #workspace;

  #parentEntity;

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

      this.observe(
        entry?.name,
        (name) => (this._name = name),
        'pickerBlockName'
      );
      this.observe(
        entry?.contentElementTypeIcon,
        (icon) => (this._icon = icon),
        'pickerBlockIcon'
      );

      this.#init();
    });

    // Skip past any block workspaces to the document, media or member being edited.
    this.consumeContext(UMB_CONTENT_WORKSPACE_CONTEXT, (workspace) => {
      this.#workspace = workspace;
      this.#init();
    }).passContextAliasMatches();

    // Only provided from v16, by alias so the import doesn't fail on v15.
    this.consumeContext('UmbParentEntityContext', (parentEntity) => {
      this.#parentEntity = parentEntity;
    });
  }

  updated(changed) {
    super.updated(changed);

    if (changed.has('content')) {
      this.#syncSelection();
    }
  }

  async #init() {
    if (!this.#manager || !this.#entry || !this.#workspace || this.#initialised)
      return;

    this.#initialised = true;

    await this.#manager.contentTypesLoaded;

    const contentTypeKey = this.#entry.getContent()?.contentTypeKey;
    const structure = contentTypeKey
      ? this.#manager.getStructure(contentTypeKey)
      : undefined;

    if (!structure) return;

    const property = await this.#getPickerProperty(structure);

    if (!property) {
      console.warn(
        `Picker block "${this._name ?? contentTypeKey}" has no ${treePickerEditorAlias} or single ${linkPickerEditorAlias} property.`
      );
      return;
    }

    this.#picker =
      property.dataType.editorAlias === linkPickerEditorAlias
        ? this.#createLinkPicker(property)
        : await this.#createTreePicker(property);

    this.#syncSelection();

    if (this.#getValue()?.length || !this.#isNew()) return;

    // Opening the picker before the block catalogue closes would close it along with the catalogue.
    await this.#whenModalsClosed();

    this.#openPicker();
  }

  async #getPickerProperty(structure) {
    const repository = new UmbDataTypeDetailRepository(this);

    for (const property of await structure.getContentTypeProperties()) {
      const { data } = await repository.requestByUnique(
        property.dataType.unique
      );

      const isTreePicker = data?.editorAlias === treePickerEditorAlias;
      const isLinkPicker =
        data?.editorAlias === linkPickerEditorAlias &&
        getConfig(data, 'maxNumber') == 1;

      if (isTreePicker || isLinkPicker) {
        return {
          ...property,
          dataType: data
        };
      }
    }
  }

  async #createTreePicker(property) {
    const startNode = getConfig(property.dataType, 'startNode');
    const type = pickerTypes[startNode?.type] ?? pickerTypes.content;
    const context = new type.context(this);

    context.min = parseNumber(getConfig(property.dataType, 'minNumber'), 0);
    context.max = parseNumber(
      getConfig(property.dataType, 'maxNumber'),
      Infinity
    );

    this.observe(
      context.selectedItems,
      (items) => (this._items = items),
      'pickerBlockItems'
    );

    const pickerStartNode = await this.#getStartNode(startNode, type);
    const allowedContentTypes = getConfig(property.dataType, 'filter')
      ?.split(',')
      .filter(Boolean)
      .map((unique) => ({
        unique,
        entityType: type.contentTypeEntityType
      }));

    return {
      property,
      sync: (value) => context.setSelection(value.map((x) => x.unique)),
      open: async () => {
        await context.openPicker(
          {
            hideTreeRoot: true,
            startNode: pickerStartNode
          },
          {
            allowedContentTypes
          }
        );

        return context.getSelection().map((unique) => ({
          type: type.entityType,
          unique
        }));
      }
    };
  }

  #createLinkPicker(property) {
    return {
      property,
      sync: (value) => (this._items = value),
      open: async () => {
        const modalManager = await this.getContext(UMB_MODAL_MANAGER_CONTEXT);
        const link = this.#getValue()?.[0];

        const result = await modalManager
          .open(this, UMB_LINK_PICKER_MODAL, {
            modal: {
              size: getConfig(property.dataType, 'overlaySize') ?? 'small'
            },
            data: {
              index: link ? 0 : null,
              isNew: !link,
              config: {
                hideAnchor: !!getConfig(property.dataType, 'hideAnchor'),
                documentLinksConfig: {
                  allowCultureSpecificLinks: !!getConfig(
                    property.dataType,
                    'allowCultureSpecificDocumentLinks'
                  )
                }
              }
            },
            value: {
              link: { ...link }
            }
          })
          .onSubmit()
          .catch(() => undefined);

        const selected = result?.link ?? link;

        return selected ? [selected] : [];
      }
    };
  }

  async #getStartNode(startNode, type) {
    if (startNode?.id) {
      return {
        unique: startNode.id,
        entityType: type.entityType
      };
    }

    if (!startNode?.dynamicRoot) return;

    const unique = await this.#getDynamicRoot(startNode.dynamicRoot);

    if (!unique) return;

    return {
      unique,
      entityType: type.entityType
    };
  }

  // The core dynamic root repository is only importable from v17, so query the API as it does.
  async #getDynamicRoot(dynamicRoot) {
    const body = {
      context: {
        id:
          this.#workspace.getIsNew?.() === true
            ? null
            : (this.#workspace.getUnique() ?? null),
        parent: {
          id:
            this.#parentEntity?.getParent()?.unique ??
            '00000000-0000-0000-0000-000000000000'
        }
      },
      query: {
        origin: {
          alias: dynamicRoot.originAlias,
          id: dynamicRoot.originKey
        },
        steps:
          dynamicRoot.querySteps?.map((step) => ({
            alias: step.alias,
            documentTypeIds: step.anyOfDocTypeKeys
          })) ?? []
      }
    };

    // v15 takes `requestBody` and resolves the response, v16+ takes `body` and resolves `{ data }`.
    const response = await DynamicRootService.postDynamicRootQuery({
      body,
      requestBody: body
    }).catch(() => undefined);

    return (response?.data ?? response)?.roots?.[0];
  }

  // Blocks missing from the saved document were added in this editing session.
  #isNew() {
    const persisted = this.#workspace.getPersistedData?.();

    return (
      !persisted ||
      !JSON.stringify(persisted).includes(this.#entry.getContentKey())
    );
  }

  async #whenModalsClosed() {
    const modalManager = await this.getContext(UMB_MODAL_MANAGER_CONTEXT);
    const modal = await this.getContext(UMB_MODAL_CONTEXT).catch(
      () => undefined
    );

    await new Promise((resolve) => {
      this.observe(
        modalManager?.modals,
        (modals) => {
          if (modals?.length && modals[modals.length - 1] !== modal) return;

          this.removeUmbControllerByAlias('pickerBlockModals');
          resolve();
        },
        'pickerBlockModals'
      );
    });
  }

  #getValue() {
    return this.content?.[this.#picker?.property.alias];
  }

  #syncSelection() {
    this.#picker?.sync(this.#getValue() ?? []);
  }

  #setValue(value) {
    const { property } = this.#picker;

    const content = this.#manager.getContentOf(this.#entry.getContentKey());
    const variantId = (
      this.#manager.getVariantId() ?? UmbVariantId.CreateInvariant()
    ).toVariant(property.variesByCulture, property.variesBySegment);

    const entry = {
      editorAlias: property.dataType.editorAlias,
      alias: property.alias,
      ...variantId.toObject(),
      value
    };

    const values = [...(content.values ?? [])];
    const index = values.findIndex(
      (x) => x.alias === property.alias && variantId.compare(x)
    );

    if (index > -1) {
      values[index] = entry;
    } else {
      values.push(entry);
    }

    this.#manager.setOneContent({
      ...content,
      values
    });
  }

  async #openPicker() {
    if (this.readonly || this._active || !this.#picker) return;

    this._active = true;

    try {
      const value = await this.#picker.open();

      if (!value.length) {
        this.#entry.delete();
        return;
      }

      this.#setValue(value);
    } finally {
      this._active = false;
    }
  }

  #onKeyDown(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;

    event.preventDefault();

    this.#openPicker();
  }

  render() {
    return html`
      <div
        id="picker"
        role="button"
        tabindex=${this.readonly ? '-1' : '0'}
        aria-label=${this._name ?? nothing}
        ?active=${this._active}
        ?readonly=${this.readonly}
        @click=${this.#openPicker}
        @keydown=${this.#onKeyDown}
      >
        ${this._items.length ? this.#renderItems() : this.#renderEmpty()}
      </div>
    `;
  }

  #renderItems() {
    return repeat(
      this._items,
      (item) => item.unique ?? item.url,
      (item) => this.#renderItem(item)
    );
  }

  // Rendered like the core block list's umb-ref-list-block, rather than with umb-entity-item-ref, so each item matches the height of the surrounding blocks.
  #renderItem(item) {
    const culture = this.#manager?.getVariantId()?.culture;
    const variant =
      item.variants?.find((x) => x.culture === culture) ?? item.variants?.[0];
    const type = item.documentType ?? item.mediaType ?? item.memberType;
    const icon =
      type?.icon ?? item.icon ?? (item.url ? 'icon-link' : undefined);
    const name = variant?.name ?? item.name;

    return html`
      <uui-ref-node
        standalone
        readonly
        name=${name || item.url || nothing}
        detail=${name && item.url ? item.url : nothing}
      >
        ${icon ? html`<umb-icon slot="icon" name=${icon}></umb-icon>` : nothing}
        ${variant?.state === 'Draft'
          ? html`<uui-tag size="s" slot="tag" look="secondary">Draft</uui-tag>`
          : nothing}
        ${item.isTrashed
          ? html`<uui-tag size="s" slot="tag" color="danger">Trashed</uui-tag>`
          : nothing}
      </uui-ref-node>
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
      margin-bottom: 1px;
    }

    #picker {
      border-radius: var(--uui-border-radius);
      display: block;
      outline: none;
      cursor: pointer;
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

    /* Match the core block list's umb-ref-list-block. */
    uui-ref-node {
      min-height: var(--uui-size-16);
    }

    uui-ref-node:not(:last-child) {
      margin-bottom: 1px;
    }
  `;
}

function getConfig(dataType, alias) {
  return dataType.values?.find((x) => x.alias === alias)?.value;
}

function parseNumber(value, fallback) {
  const number = Number(value);

  return !isNaN(number) && number > 0 ? number : fallback;
}

customElements.define('our-umbraco-picker-block', PickerBlockElement);

export default PickerBlockElement;
