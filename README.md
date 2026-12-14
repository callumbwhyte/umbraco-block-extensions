# Umbraco Block Extensions

<img src="docs/img/logo.png?raw=true" alt="Umbraco Block Extensions" width="250" align="right" />

[![NuGet release](https://img.shields.io/nuget/v/Our.Umbraco.Extensions.Blocks.svg)](https://www.nuget.org/packages/Our.Umbraco.Extensions.Blocks/)

## Getting started

This package is supported on Umbraco v15.3+

### Installation

Umbraco Block Extensions is available via [NuGet](https://www.nuget.org/packages/Our.Umbraco.Extensions.Blocks/).

To install with the .NET CLI, run the following command:

    $ dotnet add package Our.Umbraco.Extensions.Blocks

To install from within Visual Studio, use the NuGet Package Manager UI or run the following command:

    PM> Install-Package Our.Umbraco.Extensions.Blocks

## Usage

Umbraco Block Extensions includes extensions for cleanly working with Blocks (Block List, Block Grid) in Umbraco.

Use `GetBlocks(x => ...)` and `GetBlocks<T>(x => ...)` methods to locate Blocks matching specific criteria or types - also works with the singular `GetBlock()` / `GetBlocks()` methods.

On an individual Block the `GetContent<T>()` and `GetSettings<T>()` methods allow retrieving the content or settings in a null / type safe way.

The `Html.RenderElement()` and `Html.RenderElements()` helpers make it easy to render HTML views for a mixed list of Blocks, passing the content model as the primary view model. Use the `ViewData.GetSettings<T>()` helper to access contextual settings in a null / type safe way.

### Picker Blocks

The custom "Picker" Block view can be used to render a Multi Node Tree Picker or single Multi URL Picker property as if it were a Block. This allows to mix-and-match inline Blocks with external picked content or links within a single interface.

Create an [Element Type](https://docs.umbraco.com/umbraco-cms/fundamentals/data/defining-content/default-document-types) with a single Multi Node Tree Picker or Multi URL Picker property and assign it to a Block List or Block Grid editor.

Custom Block views are registered as extensions rather than selected in the Block configuration. Register the "Picker" Block view for your Element Types in an `umbraco-package.json` file within your site's `App_Plugins` folder:

```json
{
  "name": "My Site",
  "extensions": [
    {
      "type": "blockEditorCustomView",
      "alias": "MySite.BlockView.Picker",
      "name": "Picker Block View",
      "elementName": "our-umbraco-picker-block",
      "forContentTypeAlias": ["contentPicker"]
    }
  ]
}
```

The view uses the first Multi Node Tree Picker property on the Element Type, respecting its start node and allowed types. A maximum of 1 opens a single item picker. Dynamic roots are supported, though on v15 they can only be resolved once the document has been saved. Content, Media and Member pickers are all supported.

Multi URL Picker properties are used when their maximum is set to 1, opening the link picker with the property's overlay size, anchor and culture specific link configuration. The link is displayed by its title, with the URL underneath.

Picked items are displayed in place of the Block, and clicking the Block opens the picker rather than the Block editor. When a new Block is created the picker opens automatically, and if it's closed with nothing picked the Block is removed.

Enable "Hide content editor" on the Block to remove the edit action, so the picker is the only way to change the Block.

## Contribution guidelines

To raise a new bug, create an issue on the GitHub repository. To fix a bug or add new features, fork the repository and send a pull request with your changes. Feel free to add ideas to the repository's issues list if you would to discuss anything related to the library.

### Who do I talk to?

This project is maintained by [Callum Whyte](https://callumwhyte.com/) and contributors. If you have any questions about the project please raising an issue on GitHub.

## Credits

The package logo uses the [Block](https://thenounproject.com/icon/block-8187259/) icon from the [Noun Project](https://thenounproject.com/) by [Wahyu Adam](https://thenounproject.com/creator/flatsain141/), licensed under [CC BY 3.0 US](https://creativecommons.org/licenses/by/3.0/us/).

## License

Copyright &copy; 2026 [Callum Whyte](https://callumwhyte.com/), and other contributors

Licensed under the [MIT License](LICENSE.md).