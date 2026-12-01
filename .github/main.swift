//
//  main.swift
//  ReadmeGenerator
//
//  Created by Serhii Londar on 4/23/19.
//  Copyright © 2019 Serhii Londar. All rights reserved.
//

import Foundation

// MARK: - Dynamic Header Generator
func generateHeader(totalApps: Int, categoriesCount: Int, languageStats: [String: Int], contentsMarkdown: String) -> String {
    let dateFormatter = DateFormatter()
    dateFormatter.dateFormat = "MMMM d, yyyy"
    let lastUpdated = dateFormatter.string(from: Date())
    
    // Get top 5 languages
    let topLanguages = languageStats.sorted { $0.value > $1.value }.prefix(5)
    let languagesSummary = topLanguages.map { "\($0.key): \($0.value)" }.joined(separator: " • ")
    
    return """
<div align="center">
  <a href="https://vshymanskyy.github.io/StandWithUkraine">
    <img src="https://raw.githubusercontent.com/vshymanskyy/StandWithUkraine/main/banner2-direct.svg" alt="Stand With Ukraine" />
  </a>
  
  <img src="./icons/icon.png">
  <h1>Awesome macOS Open Source Applications</h1>
  <p>A curated list of open source applications for macOS</p>
  <p>
    <a href="https://github.com/sindresorhus/awesome"><img alt="Awesome" src="https://awesome.re/badge.svg" /></a>
    <a href="https://gitter.im/open-source-mac-os-apps/Lobby"><img alt="Join the chat at gitter" src="https://badges.gitter.im/Join%20Chat.svg" /></a>
    <a href="https://t.me/opensourcemacosapps"><img alt="Telegram Channel" src="https://img.shields.io/badge/Telegram-Channel-blue.svg" /></a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Total%20Apps-\(totalApps)-blue" alt="Total Apps"/>
    <img src="https://img.shields.io/badge/Categories-\(categoriesCount)-green" alt="Categories"/>
    <img src="https://img.shields.io/badge/Last%20Updated-\(lastUpdated.replacingOccurrences(of: " ", with: "%20"))-orange" alt="Last Updated"/>
  </p>
</div>

<p align="center">
  <a href="#audio">Audio</a> •
  <a href="#backup">Backup</a> •
  <a href="#browser">Browser</a> •
  <a href="#chat">Chat</a> •
  <a href="#cryptocurrency">Crypto</a> •
  <a href="#database">Database</a> •
  <a href="#development">Dev</a> •
  <a href="#editors">Editors</a> •
  <a href="#graphics">Graphics</a> •
  <a href="#productivity">Productivity</a> •
  <a href="#utilities">Utilities</a>
</p>

List of awesome open source applications for macOS. This list contains a lot of native, and cross-platform apps. The main goal of this repository is to find free open source apps and start contributing. Feel free to [contribute](CONTRIBUTING.md) to the list, any suggestions are welcome!

To receive all new or popular applications you can join our [telegram channel](https://t.me/opensourcemacosapps).

## Support

Hey friend! Help me out for a couple of :beers:!  <span class="badge-patreon"><a href="https://www.patreon.com/serhiilondar" title="Donate to this project using Patreon"><img src="https://img.shields.io/badge/patreon-donate-yellow.svg" alt="Patreon donate button" /></a></span>

## 📊 Statistics

| Metric | Count |
|--------|-------|
| 📱 Total Applications | \(totalApps) |
| 📂 Categories | \(categoriesCount) |
| 🔝 Top Languages | \(languagesSummary) |

## Contents
\(contentsMarkdown)

## Applications

"""
}

let footer = """

<div align="right"><a href="#contents">⬆️ Back to Top</a></div>

## Contributors

Thanks to all the people who contribute:

<a href="https://github.com/serhii-londar/open-source-mac-os-apps/graphs/contributors"><img src="https://opencollective.com/open-source-mac-os-apps/contributors.svg?width=890&button=false" /></a>
"""

class JSONApplications: Codable {
    let applications: [JSONApplication]
    
    enum CodingKeys: String, CodingKey {
        case applications
    }
    
    init(applications: [JSONApplication]) {
        self.applications = applications
    }
    
    required public init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        applications = try values.decodeIfPresent([JSONApplication].self, forKey: .applications) ?? []
    }
}

class JSONApplication: Codable {
    var title: String
    var iconURL: String
    var repoURL: String
    var shortDescription: String
    var languages: [String]
    var screenshots: [String]
    var categories: [String]
    var officialSite: String
    // Optional metadata for richer README rendering
    var homebrewCask: String?
    var macOSVersion: String?  // Minimum macOS version required
    var appStoreURL: String?   // Optional Mac App Store link (apps.apple.com), separate from the official site
    var deprecated: Bool?      // Mark if app is no longer maintained
    var sourceAvailable: Bool? // Mark if the license is source-available, not OSI open source
    
    enum CodingKeys: String, CodingKey {
        case title
        case iconURL = "icon_url"
        case repoURL = "repo_url"
        case shortDescription = "short_description"
        case languages
        case screenshots
        case categories
        case officialSite = "official_site"
        case homebrewCask = "homebrew_cask"
        case macOSVersion = "macos_version"
        case appStoreURL = "app_store_url"
        case deprecated
        case sourceAvailable = "source_available"
    }
    
    init(title: String, iconURL: String, repoURL: String, shortDescription: String, languages: [String], screenshots: [String], categories: [String], officialSite: String, homebrewCask: String? = nil, macOSVersion: String? = nil, appStoreURL: String? = nil, deprecated: Bool? = nil, sourceAvailable: Bool? = nil) {
        self.title = title
        self.iconURL = iconURL
        self.repoURL = repoURL
        self.shortDescription = shortDescription
        self.languages = languages
        self.screenshots = screenshots
        self.categories = categories
        self.officialSite = officialSite
        self.homebrewCask = homebrewCask
        self.macOSVersion = macOSVersion
        self.appStoreURL = appStoreURL
        self.deprecated = deprecated
        self.sourceAvailable = sourceAvailable
    }
}

struct Category: Equatable {
    let title: String
    let id: String
    let fullId: String
    let parent: String?
}

// MARK: - Dynamic Category Parsing & Normalization
private let legacySubcategoryParents: [String: String] = [
    "git": "development",
    "ios--macos": "development",
    "json-parsing": "development",
    "web-development": "development",
    "other-development": "development",
    "csv": "editors",
    "json": "editors",
    "markdown": "editors",
    "tex": "editors",
    "text": "editors"
]

private let categorySynonyms: [String: String] = [
    "utility": "utilities",
    "file transfare": "sharing-files",
    "android": "utilities"
]

func parseCategoryString(_ raw: String) -> (parent: String?, id: String, fullId: String)? {
    let cleaned = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if cleaned.isEmpty || cleaned == "macos" {
        return nil
    }
    
    // Special handling for ios/macos (both top-level "ios/macos" and child "development/ios/macos")
    if cleaned == "ios/macos" || cleaned == "ios--macos" {
        return (parent: "development", id: "ios--macos", fullId: "development/ios--macos")
    }
    if cleaned.hasSuffix("/ios/macos") {
        let parentPart = String(cleaned.dropLast("/ios/macos".count))
        let parentId = parentPart.replacingOccurrences(of: " ", with: "-")
        return (parent: parentId, id: "ios--macos", fullId: "\(parentId)/ios--macos")
    }
    
    let normalizedRaw = categorySynonyms[cleaned] ?? cleaned
    
    if normalizedRaw.contains("/") {
        let parts = normalizedRaw.split(separator: "/", maxSplits: 1).map(String.init)
        let parentId = parts[0].trimmingCharacters(in: .whitespaces).replacingOccurrences(of: " ", with: "-")
        var childId = parts[1].trimmingCharacters(in: .whitespaces)
            .replacingOccurrences(of: " / ", with: "--")
            .replacingOccurrences(of: "/", with: "--")
            .replacingOccurrences(of: " ", with: "-")
        if childId == "ios-macos" {
            childId = "ios--macos"
        }
        return (parent: parentId, id: childId, fullId: "\(parentId)/\(childId)")
    }
    
    let id = normalizedRaw.replacingOccurrences(of: " ", with: "-")
    if let legacyParent = legacySubcategoryParents[id] {
        return (parent: legacyParent, id: id, fullId: "\(legacyParent)/\(id)")
    }
    
    return (parent: nil, id: id, fullId: id)
}

func formatCategoryTitle(_ id: String) -> String {
    switch id {
    case "ai": return "AI"
    case "csv": return "CSV"
    case "ide": return "IDE"
    case "ios--macos", "ios-macos": return "iOS / macOS"
    case "json": return "JSON"
    case "json-parsing": return "JSON Parsing"
    case "tex": return "TeX"
    case "vpn--proxy", "vpn-proxy": return "VPN & Proxy"
    default:
        if id.contains("--") {
            return id.components(separatedBy: "--")
                .map { formatCategoryTitle($0) }
                .joined(separator: " / ")
        }
        return id.split(separator: "-")
            .map { $0.capitalized }
            .joined(separator: " ")
    }
}

func buildCategories(from applications: [JSONApplication]) -> (topLevel: [Category], subcategories: [Category]) {
    var topLevelMap: [String: Category] = [:]
    var subcategoryMap: [String: Category] = [:]
    
    for app in applications {
        var normalizedCategories: [String] = []
        for rawCat in app.categories {
            guard let parsed = parseCategoryString(rawCat) else { continue }
            if !normalizedCategories.contains(parsed.fullId) {
                normalizedCategories.append(parsed.fullId)
            }
            
            if let parentId = parsed.parent {
                if topLevelMap[parentId] == nil {
                    topLevelMap[parentId] = Category(
                        title: formatCategoryTitle(parentId),
                        id: parentId,
                        fullId: parentId,
                        parent: nil
                    )
                }
                if subcategoryMap[parsed.fullId] == nil {
                    subcategoryMap[parsed.fullId] = Category(
                        title: formatCategoryTitle(parsed.id),
                        id: parsed.id,
                        fullId: parsed.fullId,
                        parent: parentId
                    )
                }
            } else {
                if topLevelMap[parsed.id] == nil {
                    topLevelMap[parsed.id] = Category(
                        title: formatCategoryTitle(parsed.id),
                        id: parsed.id,
                        fullId: parsed.fullId,
                        parent: nil
                    )
                }
            }
        }
        app.categories = normalizedCategories
    }
    
    let sortedTopLevel = topLevelMap.values.sorted { $0.title < $1.title }
    let sortedSubcategories = subcategoryMap.values.sorted { $0.title < $1.title }
    return (sortedTopLevel, sortedSubcategories)
}

class ReadmeGenerator {
    var readmeString = String.empty
    
    func generateReadme() {
        print("Start")
        do {
            let thisFilePath: String = #file
            var url = URL(fileURLWithPath: thisFilePath)
            url = url.deletingLastPathComponent().deletingLastPathComponent()

            let applicationsUrl = url.appendingPathComponent(FilePaths.applications.rawValue)
            let applicationsData = try Data(contentsOf: applicationsUrl)
            let jsonDecoder = JSONDecoder()
            let applicationsObject = try jsonDecoder.decode(JSONApplications.self, from: applicationsData)
            let applications = applicationsObject.applications
            
            // Validate applications
            var validApplications = applications.filter { app in
                let isValid = !app.title.isEmpty && !app.repoURL.isEmpty
                if !isValid {
                    print("⚠️ Warning: Skipping invalid app - Title: '\(app.title)', URL: '\(app.repoURL)'")
                }
                return isValid
            }
            
            // Sort applications alphabetically by title to minimize merge conflicts
            validApplications.sort {
                let lhs = $0.title.lowercased()
                let rhs = $1.title.lowercased()
                if lhs != rhs { return lhs < rhs }
                if $0.title != $1.title { return $0.title < $1.title }
                return $0.repoURL < $1.repoURL
            }
            
            print("📊 Total apps: \(validApplications.count), Invalid/skipped: \(applications.count - validApplications.count)")

            // Point icons and screenshots at the image itself (see normalizeImageURL),
            // and store each language under one spelling (see canonicalLanguageKey)
            for app in validApplications {
                app.iconURL = normalizeImageURL(app.iconURL)
                app.screenshots = app.screenshots.map(normalizeImageURL)
                var seenLanguages = Set<String>()
                app.languages = app.languages
                    .map(canonicalLanguageKey)
                    .filter { !$0.isEmpty && seenLanguages.insert($0).inserted }
            }
            
            // Build categories dynamically from applications
            let (categories, subcategories) = buildCategories(from: validApplications)
            let allCategories = categories + subcategories
            
            // Calculate language statistics
            var languageStats: [String: Int] = [:]
            for app in validApplications {
                for lang in app.languages {
                    let normalizedLang = normalizeLanguageName(lang)
                    languageStats[normalizedLang, default: 0] += 1
                }
            }
            
            // Generate dynamic Table of Contents
            var tocLines: [String] = []
            for category in categories {
                tocLines.append("- [\(category.title)](#\(generateAnchorId(category.id)))")
                let childCategories = subcategories
                    .filter { $0.parent == category.id }
                    .sorted { $0.title < $1.title }
                for sub in childCategories {
                    tocLines.append("  - [\(sub.title)](#\(generateAnchorId(sub.id)))")
                }
            }
            let contentsMarkdown = tocLines.joined(separator: "\n")
            
            // Generate header with statistics
            let header = generateHeader(
                totalApps: validApplications.count,
                categoriesCount: allCategories.count,
                languageStats: languageStats,
                contentsMarkdown: contentsMarkdown
            )
            
            readmeString.append(header)
            print("Start iteration....")
            
            for category in categories {
                // Add category header with emoji and count
                let categoryApps = validApplications.filter {
                    $0.categories.contains(category.fullId) || $0.categories.contains(category.id)
                }
                let categoryCount = categoryApps.count
                let categoryEmoji = getCategoryEmoji(category.id)
                readmeString.append(String.anchorHTMLbegin + generateAnchorId(category.id) + String.anchorHTMLend + String.enter + String.enter)
                readmeString.append(String.section + String.space + categoryEmoji + String.space + category.title + String.space + "(\(categoryCount))" + String.enter)
                
                let categoryApplications = categoryApps.sorted { $0.title.lowercased() < $1.title.lowercased() }
                for application in categoryApplications {
                    readmeString.append(application.markdownDescription())
                }
                readmeString.append(String.enter)
                
                let childCategories = subcategories
                    .filter { $0.parent == category.id }
                    .sorted { $0.title < $1.title }
                guard !childCategories.isEmpty else { continue }
                
                for subcategory in childCategories {
                    let subcategoryApps = validApplications.filter {
                        $0.categories.contains(subcategory.fullId) || $0.categories.contains(subcategory.id)
                    }
                    let subcategoryCount = subcategoryApps.count
                    let subcategoryEmoji = getCategoryEmoji(subcategory.id)
                    readmeString.append(String.anchorHTMLbegin + generateAnchorId(subcategory.id) + String.anchorHTMLend + String.enter + String.enter)
                    readmeString.append(String.subsection + String.space + subcategoryEmoji + String.space + subcategory.title + String.space + "(\(subcategoryCount))" + String.enter)
                    
                    let subApplications = subcategoryApps.sorted { $0.title.lowercased() < $1.title.lowercased() }
                    for application in subApplications {
                        readmeString.append(application.markdownDescription())
                    }
                    readmeString.append(String.enter)
                }
            }
            print("Finish iteration...")
            readmeString.append(footer)
            try readmeString.data(using: .utf8)?.write(to: url.appendingPathComponent(FilePaths.readme.rawValue))
            
            // Generate JSON API file for external consumers
            try generateAPIFile(applications: validApplications, categories: allCategories, to: url)

            // Refresh the crawlable (JSON-LD + <noscript>) blocks of the GitHub Pages site
            try updateSiteIndex(applications: validApplications, categories: categories, subcategories: subcategories, baseURL: url)

            // Write normalized and sorted applications back to applications.json
            try saveNormalizedApplications(validApplications, to: applicationsUrl)
            
            print("✅ Finish - Generated README.md and api.json")
        } catch {
            print("❌ Error: \(error)")
        }
    }
    
    // Save normalized & sorted applications back to applications.json
    private func saveNormalizedApplications(_ applications: [JSONApplication], to fileURL: URL) throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        let data = try encoder.encode(JSONApplications(applications: applications))
        if var jsonString = String(data: data, encoding: .utf8) {
            if !jsonString.hasSuffix("\n") {
                jsonString.append("\n")
            }
            try jsonString.data(using: .utf8)?.write(to: fileURL)
        }
    }
    
    // Generate a JSON API file for external consumers
    private func generateAPIFile(applications: [JSONApplication], categories: [Category], to baseURL: URL) throws {
        let apiData: [String: Any] = [
            "generated_at": ISO8601DateFormatter().string(from: Date()),
            "total_apps": applications.count,
            "total_categories": categories.count,
            "apps_by_category": Dictionary(grouping: applications, by: { $0.categories.first ?? "other" })
                .mapValues { $0.count },
            // Category tree consumed by the GitHub Pages site (index.html / assets/app.js).
            // `id` matches the normalized values stored in applications.json.
            "categories": categories.map { category -> [String: Any] in
                var entry: [String: Any] = [
                    "id": category.fullId,
                    "title": category.title,
                    "emoji": getCategoryEmoji(category.id)
                ]
                if let parent = category.parent {
                    entry["parent"] = parent
                }
                return entry
            }
        ]
        
        let jsonData = try JSONSerialization.data(withJSONObject: apiData, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes])
        try jsonData.write(to: baseURL.appendingPathComponent("api.json"))
    }

    // MARK: - GitHub Pages SEO blocks

    // The site renders the app list with JavaScript, so crawlers and no-JS visitors get a small
    // generated summary instead: JSON-LD structured data in <head> and a <noscript> list in <main>.
    // Both live between marker comments in index.html; everything else in the file is hand-written.
    private func updateSiteIndex(applications: [JSONApplication], categories: [Category], subcategories: [Category], baseURL: URL) throws {
        let indexURL = baseURL.appendingPathComponent(FilePaths.siteIndex.rawValue)
        guard var html = try? String(contentsOf: indexURL, encoding: .utf8) else {
            print("ℹ️ index.html not found, skipping site SEO blocks")
            return
        }

        let topApps = popularApplications(applications, baseURL: baseURL, limit: SiteConstants.popularAppsLimit)

        html = replaceGeneratedBlock(in: html, name: "JSONLD", with: try jsonLDBlock(for: topApps, categories: categories))
        html = replaceGeneratedBlock(in: html, name: "NOSCRIPT", with: noscriptBlock(for: topApps, categories: categories, subcategories: subcategories))
        try html.write(to: indexURL, atomically: true, encoding: .utf8)
    }

    // Most-starred apps according to repo-stats.json (written by .github/fetch-repo-stats.mjs).
    // Falls back to alphabetical order for apps without stats.
    private func popularApplications(_ applications: [JSONApplication], baseURL: URL, limit: Int) -> [JSONApplication] {
        var starsByRepo: [String: Int] = [:]
        if let data = try? Data(contentsOf: baseURL.appendingPathComponent("repo-stats.json")),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let repos = json["repos"] as? [String: Any] {
            for (key, value) in repos {
                if let record = value as? [String: Any], let stars = record["stars"] as? Int {
                    starsByRepo[key] = stars
                }
            }
        }
        func stars(_ app: JSONApplication) -> Int {
            guard let (owner, repo) = githubOwnerRepo(from: app.repoURL) else { return -1 }
            return starsByRepo["\(owner)/\(repo)".lowercased()] ?? -1
        }
        let ranked = applications.sorted {
            let lhs = stars($0), rhs = stars($1)
            if lhs != rhs { return lhs > rhs }
            return $0.title.lowercased() < $1.title.lowercased()
        }
        return Array(ranked.prefix(limit))
    }

    private func categoryTitle(for app: JSONApplication, categories: [Category]) -> String? {
        guard let first = app.categories.first else { return nil }
        let rootId = first.split(separator: "/").first.map(String.init) ?? first
        return categories.first { $0.fullId == rootId }?.title
    }

    private func jsonLDBlock(for apps: [JSONApplication], categories: [Category]) throws -> String {
        let items: [[String: Any]] = apps.enumerated().map { index, app in
            var software: [String: Any] = [
                "@type": "SoftwareApplication",
                "name": app.title,
                "description": app.shortDescription.trimmingCharacters(in: .whitespacesAndNewlines),
                "operatingSystem": "macOS",
                "url": app.repoURL,
                "offers": ["@type": "Offer", "price": "0", "priceCurrency": "USD"]
            ]
            if let category = categoryTitle(for: app, categories: categories) {
                software["applicationCategory"] = category
            }
            return ["@type": "ListItem", "position": index + 1, "item": software]
        }
        let document: [String: Any] = [
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            "name": SiteConstants.name,
            "description": SiteConstants.description,
            "url": SiteConstants.url,
            "isPartOf": ["@type": "WebSite", "name": SiteConstants.name, "url": SiteConstants.url],
            "mainEntity": [
                "@type": "ItemList",
                "name": "Popular open source macOS apps",
                "numberOfItems": items.count,
                "itemListElement": items
            ]
        ]
        let data = try JSONSerialization.data(withJSONObject: document, options: [.sortedKeys, .withoutEscapingSlashes])
        // "</" inside a <script> element would end it early
        let json = (String(data: data, encoding: .utf8) ?? "{}").replacingOccurrences(of: "</", with: "<\\/")
        return "<script type=\"application/ld+json\">\(json)</script>"
    }

    private func noscriptBlock(for apps: [JSONApplication], categories: [Category], subcategories: [Category]) -> String {
        var lines: [String] = []
        lines.append("<noscript>")
        lines.append("  <section class=\"noscript-list\">")
        lines.append("    <p>This directory needs JavaScript for search and filters. The full list is in the <a href=\"\(SiteConstants.repoURL)#readme\">README on GitHub</a>.</p>")
        lines.append("    <h2>Popular apps</h2>")
        lines.append("    <ol>")
        for app in apps {
            let description = escapeHTML(app.shortDescription.trimmingCharacters(in: .whitespacesAndNewlines))
            lines.append("      <li><a href=\"\(escapeHTML(app.repoURL))\">\(escapeHTML(app.title))</a> — \(description)</li>")
        }
        lines.append("    </ol>")
        lines.append("    <h2>Categories</h2>")
        lines.append("    <ul>")
        for category in categories {
            let children = subcategories.filter { $0.parent == category.id }.sorted { $0.title < $1.title }
            let link = "<a href=\"\(SiteConstants.repoURL)#\(generateAnchorId(category.id))\">\(escapeHTML(category.title))</a>"
            if children.isEmpty {
                lines.append("      <li>\(link)</li>")
            } else {
                let childLinks = children
                    .map { "<a href=\"\(SiteConstants.repoURL)#\(generateAnchorId($0.id))\">\(escapeHTML($0.title))</a>" }
                    .joined(separator: ", ")
                lines.append("      <li>\(link): \(childLinks)</li>")
            }
        }
        lines.append("    </ul>")
        lines.append("  </section>")
        lines.append("</noscript>")
        return lines.joined(separator: "\n")
    }

    private func replaceGeneratedBlock(in html: String, name: String, with content: String) -> String {
        let startMarker = "<!-- GENERATED:\(name):START -->"
        let endMarker = "<!-- GENERATED:\(name):END -->"
        guard let start = html.range(of: startMarker),
              let end = html.range(of: endMarker, range: start.upperBound..<html.endIndex) else {
            print("⚠️ Warning: \(startMarker) markers not found in index.html")
            return html
        }
        return html.replacingCharacters(in: start.upperBound..<end.lowerBound, with: "\n\(content)\n")
    }
}

// Language keys as stored in applications.json: lowercase, with the historical spellings for
// C++, Objective-C, C# and CoffeeScript (the README generator and the site both read these)
func canonicalLanguageKey(_ raw: String) -> String {
    let key = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    switch key {
    case "c++": return "cpp"
    case "objective-c": return "objective_c"
    case "c#", "csharp": return "c_sharp"
    case "coffeescript": return "coffee_script"
    case "golang": return "go"
    case "free-pascal": return "pascal"
    default: return key
    }
}

// Image links that GitHub answers with an HTML page or an expiring proxy are rewritten to the image itself:
// - https://github.com/<owner>/<repo>/blob/<ref>/<path>  ->  https://raw.githubusercontent.com/<owner>/<repo>/<ref>/<path>
// - https://camo.githubusercontent.com/<digest>/<hex-encoded original URL>  ->  the original URL
func normalizeImageURL(_ raw: String) -> String {
    var trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    // Drop an empty query ("…/image.png?")
    if trimmed.hasSuffix("?") {
        trimmed.removeLast()
    }
    guard let components = URLComponents(string: trimmed), let host = components.host?.lowercased() else {
        return trimmed
    }
    let parts = components.percentEncodedPath.split(separator: "/").map(String.init)

    if host == "github.com" || host == "www.github.com", parts.count >= 5, parts[2] == "blob" {
        let path = ([parts[0], parts[1]] + parts[3...]).joined(separator: "/")
        return "https://raw.githubusercontent.com/\(path)"
    }

    // Legacy raw.github.com links redirect to raw.githubusercontent.com
    if host == "raw.github.com", parts.count >= 3 {
        return "https://raw.githubusercontent.com/\(parts.joined(separator: "/"))"
    }

    if host == "camo.githubusercontent.com", parts.count >= 2,
       let decoded = decodeHex(parts[parts.count - 1]),
       decoded.hasPrefix("http://") || decoded.hasPrefix("https://") {
        return normalizeImageURL(decoded)
    }

    return trimmed
}

private func decodeHex(_ hex: String) -> String? {
    guard !hex.isEmpty, hex.count % 2 == 0 else { return nil }
    var bytes: [UInt8] = []
    bytes.reserveCapacity(hex.count / 2)
    var index = hex.startIndex
    while index < hex.endIndex {
        let next = hex.index(index, offsetBy: 2)
        guard let byte = UInt8(hex[index..<next], radix: 16) else { return nil }
        bytes.append(byte)
        index = next
    }
    return String(bytes: bytes, encoding: .utf8)
}

private func escapeHTML(_ string: String) -> String {
    return string
        .replacingOccurrences(of: "&", with: "&amp;")
        .replacingOccurrences(of: "<", with: "&lt;")
        .replacingOccurrences(of: ">", with: "&gt;")
        .replacingOccurrences(of: "\"", with: "&quot;")
}

struct SiteConstants {
    static let name = "Awesome macOS Open Source Apps"
    static let description = "A curated, searchable directory of free and open source applications for macOS."
    static let url = "https://serhii-londar.github.io/open-source-mac-os-apps/"
    static let repoURL = "https://github.com/serhii-londar/open-source-mac-os-apps"
    static let popularAppsLimit = 30
}

// Helper function to normalize language names for statistics and labels
func normalizeLanguageName(_ lang: String) -> String {
    switch lang.lowercased() {
    case "c": return "C"
    case "cpp": return "C++"
    case "c_sharp": return "C#"
    case "clojure": return "Clojure"
    case "coffee_script": return "CoffeeScript"
    case "css": return "CSS"
    case "elm": return "Elm"
    case "go": return "Go"
    case "haskell": return "Haskell"
    case "java": return "Java"
    case "javascript": return "JavaScript"
    case "lua": return "Lua"
    case "metal": return "Metal"
    case "objective_c": return "Objective-C"
    case "python": return "Python"
    case "ruby": return "Ruby"
    case "rust": return "Rust"
    case "shell": return "Shell"
    case "swift": return "Swift"
    case "typescript": return "TypeScript"
    default: return lang.capitalized
    }
}

// Helper function to generate GitHub-compatible anchor IDs from titles
func generateAnchorId(_ title: String) -> String {
    return title.lowercased()
        .replacingOccurrences(of: " / ", with: "--")  // Handle " / " like GitHub does
        .replacingOccurrences(of: "/", with: "-")
        .replacingOccurrences(of: " & ", with: "--")  // Handle " & " like GitHub does
        .replacingOccurrences(of: "&", with: "-")
        .replacingOccurrences(of: " ", with: "-")
}

extension String {
    static let empty = ""
    static let space = " "
    static let enter = "\n"
    static let section = "###"
    static let subsection = "####"
    static let iconPrefix = "_icon"
    static let anchorHTMLbegin = "<a name=\""
    static let anchorHTMLend = "\"/>"
}

extension JSONApplication {
    func markdownDescription() -> String {
        let deprecatedIndicator = (self.deprecated ?? false) ? " ⚠️ **[Deprecated]**" : ""
        let sourceAvailableIndicator = (self.sourceAvailable ?? false) ? " ⚠️ **[Source-available, not OSI]**" : ""
        let macOSBadge = self.macOSVersion.map { " `(macOS \($0)+)`" } ?? ""
        let cleanSite = self.officialSite.trimmingCharacters(in: .whitespacesAndNewlines)
        let websiteLink = cleanSite.isEmpty ? "" : " ([Website](\(cleanSite)))"
        let cleanStore = (self.appStoreURL ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let appStoreLink = cleanStore.isEmpty ? "" : " ([App Store](\(cleanStore)))"
        let cleanDesc = self.shortDescription.trimmingCharacters(in: .whitespacesAndNewlines)
        let languageTags = self.languages.map { "`\(normalizeLanguageName($0))`" }.joined(separator: " ")
        let languagesSuffix = languageTags.isEmpty ? "" : " — \(languageTags)"
        
        return "- [\(self.title)](\(self.repoURL))\(deprecatedIndicator)\(sourceAvailableIndicator)\(macOSBadge) - \(cleanDesc)\(websiteLink)\(appStoreLink)\(languagesSuffix)\n"
    }
}

// MARK: - Helpers
private func githubOwnerRepo(from repoURL: String) -> (String, String)? {
    guard repoURL.contains("github.com") else { return nil }
    let parts = repoURL.split(separator: "/").map(String.init)
    guard let owner = parts.drop(while: { $0 != "github.com" }).dropFirst().first,
          let repoRaw = parts.drop(while: { $0 != "github.com" }).dropFirst(2).first else { return nil }
    let repo = repoRaw.replacingOccurrences(of: ".git", with: "")
    return (owner, repo)
}

private func isAppStoreURL(_ string: String) -> Bool {
    return string.contains("apps.apple.com") || string.contains("itunes.apple.com")
}

// Helper function to get emoji for categories
func getCategoryEmoji(_ categoryId: String) -> String {
    switch categoryId {
    case "ai": return "🤖"
    case "audio": return "🎵"
    case "backup": return "💾"
    case "blockchain": return "⛓️"
    case "browser": return "🌐"
    case "chat": return "💬"
    case "cryptocurrency": return "💰"
    case "database": return "🗄️"
    case "development": return "👨‍💻"
    case "downloader": return "⬇️"
    case "editors": return "📝"
    case "extensions": return "🧩"
    case "finance": return "💵"
    case "finder": return "🔍"
    case "games": return "🎮"
    case "graphics": return "🎨"
    case "ide": return "💻"
    case "images": return "🖼️"
    case "keyboard": return "⌨️"
    case "mail": return "📧"
    case "medical": return "🏥"
    case "menubar": return "📊"
    case "music": return "🎧"
    case "news": return "📰"
    case "notes": return "📔"
    case "other": return "📦"
    case "player": return "▶️"
    case "podcast": return "🎙️"
    case "productivity": return "⏱️"
    case "screensaver": return "🌙"
    case "security": return "🔒"
    case "sharing-files": return "📤"
    case "social-networking": return "👥"
    case "streaming": return "📡"
    case "subtitles": return "💬"
    case "system": return "⚙️"
    case "terminal": return "📺"
    case "touch-bar": return "🎚️"
    case "utilities": return "🛠️"
    case "video": return "🎬"
    case "vpn--proxy": return "🔐"
    case "wallpaper": return "🖥️"
    case "window-management": return "🪟"
    // Subcategories
    case "git": return "📦"
    case "ios--macos": return "📱"
    case "json-parsing": return "🔄"
    case "web-development": return "🌍"
    case "other-development": return "🔧"
    case "csv": return "📊"
    case "json": return "📋"
    case "markdown": return "📝"
    case "tex": return "📐"
    case "text": return "✏️"
    default: return "📦"
    }
}

enum FilePaths: String {
    case readme = "./README.md"
    case applications = "./applications.json"
    case siteIndex = "./index.html"
}

struct Constants {
    static let detailsBeginString = "<details> <summary> Screenshots </summary> <p float=\"left\">"
    static let detailsEndString = "</p></details>"
    static let srcLinePattern = "<bt><img src='%@' width=\"400\"/>"
    
    static let startProcessString = "### Database"
    static let endProcessString = "### Development"
    
    static func regex(for type: String) -> String {
        return "\\((.+\\.\(type))"
    }
    static func regex1(for type: String) -> String {
        return "\\\"(.+\\.\(type))"
    }
}

ReadmeGenerator().generateReadme()
