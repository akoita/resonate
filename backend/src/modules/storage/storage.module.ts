import { Module, Global } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { StorageProvider } from './storage_provider';
import { createStorageProvider } from './storage_provider.factory';

@Global()
@Module({
    imports: [ConfigModule],
    providers: [
        {
            provide: StorageProvider,
            useFactory: createStorageProvider,
            inject: [ConfigService],
        },
    ],
    exports: [StorageProvider],
})
export class StorageModule { }
