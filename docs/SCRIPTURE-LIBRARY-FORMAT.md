# Local Bible JSON format for ChurchFlow

ChurchFlow does not bundle a Bible translation. Import only a translation file that your church or organisation is authorised to use for projection and distribution.

## Supported JSON structure

The imported file must contain a translation label and a list of books. Each book contains an array of chapters, and each chapter is an array of verse strings. Array positions are one-based Bible chapter and verse numbers.

```json
{
  "translation": "Your licensed translation name",
  "books": [
    {
      "name": "Example Book",
      "chapters": [
        [
          "Text of verse one",
          "Text of verse two"
        ],
        [
          "Text of chapter two, verse one"
        ]
      ]
    }
  ]
}
```

## Import and use

1. Open ChurchFlow and choose **Scripture display** in the Library's Create content area.
2. Select the authorised JSON file. ChurchFlow validates the structure and stores it in the browser's local IndexedDB database on this computer.
3. Select a book, chapter, and verse range.
4. Review the passage and translation label, then choose **Add passage to service**.

The imported text remains local to that computer and is available offline in the same ChurchFlow browser profile. It is not uploaded to ChurchFlow or sent to an AI provider by this feature. Keep your own backup of the source JSON file.

A malformed or missing verse is not filled in automatically. Do not redistribute a translation file unless its licence permits that use.
