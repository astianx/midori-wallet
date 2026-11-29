#import <Cordova/CDVPlugin.h>
#import <ContactsUI/ContactsUI.h>
@interface MidoriVault : CDVPlugin <UIDocumentPickerDelegate, CNContactPickerDelegate>
@property(nonatomic, strong) CDVInvokedUrlCommand* fileCommand;
@property(nonatomic, strong) CDVInvokedUrlCommand* contactsCommand;
- (void)pickContacts:(CDVInvokedUrlCommand*)command;
- (void)shareText:(CDVInvokedUrlCommand*)command;
@property(nonatomic, assign) BOOL exporting;
@property(nonatomic, strong) NSURL* temporaryFile;
- (void)saveFile:(CDVInvokedUrlCommand*)command;
- (void)readFile:(CDVInvokedUrlCommand*)command;
- (void)seal:(CDVInvokedUrlCommand*)command;
- (void)open:(CDVInvokedUrlCommand*)command;
- (void)remove:(CDVInvokedUrlCommand*)command;
@end
