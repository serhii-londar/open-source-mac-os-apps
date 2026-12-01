# Contribution Guidelines

Please ensure your pull request adheres to the following guidelines:

- Search previous suggestions before making a new one, as yours may be a duplicate.
- Make an individual pull request for each suggestion.
- Edit [applications.json](https://github.com/serhii-londar/open-source-mac-os-apps/blob/master/applications.json) instead of [README.md](https://github.com/serhii-londar/open-source-mac-os-apps/blob/master/README.md). Insert your application in alphabetical order by `title` to avoid merge conflicts.
- Use the following format: 
```json
        {
            "categories": [
                "development",
                "development/git"
            ],
            "icon_url": "URL to application icon",
            "languages": [
                "Language name"
            ],
            "official_site": "Official site link",
            "app_store_url": "Optional Mac App Store link (apps.apple.com)",
            "repo_url": "Link to repository",
            "screenshots": [
                "Screenshot url 1",
                "Screenshot url 2"
            ],
            "short_description": "Description of repository.",
            "title": "Name of application"
        }
```
- `app_store_url` is optional. Use it for the Mac App Store page of the app; keep `official_site` for the project's own website.
- Categories are generated automatically from the `categories` field in [applications.json](https://github.com/serhii-londar/open-source-mac-os-apps/blob/master/applications.json). To use a child category (subcategory), use the `parent/child` format (e.g. `"development/git"`, `"development/ios--macos"` or `"development/ios/macos"`, `"editors/markdown"`). New categories or improvements to existing categorization are welcome!
- Keep descriptions short and simple, but descriptive.
- End all descriptions with a full stop/period.
- Check your spelling and grammar.
- Make sure your text editor is set to remove trailing whitespace.

#### Deleting 

Typical reasons for deleting a project:

- Doesn't build in the current Xcode
- No updates / no longer works
- Deprecated
- Lacks license

#### Projects are ineligible if:

- Lack recent commit
- README is not clear or not written in English

Your contributions are always welcome! Thank you for your suggestions! :smiley:
