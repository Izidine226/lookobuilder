export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      characters: {
        Row: {
          created_at: string
          description: string
          id: string
          image_url: string | null
          kling_element_id: number | null
          kling_element_synced_at: string | null
          name: string
          owner_id: string | null
          series_id: string
          updated_at: string
          visual_descriptor: string | null
        }
        Insert: {
          created_at?: string
          description?: string
          id?: string
          image_url?: string | null
          kling_element_id?: number | null
          kling_element_synced_at?: string | null
          name: string
          owner_id?: string | null
          series_id: string
          updated_at?: string
          visual_descriptor?: string | null
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          image_url?: string | null
          kling_element_id?: number | null
          kling_element_synced_at?: string | null
          name?: string
          owner_id?: string | null
          series_id?: string
          updated_at?: string
          visual_descriptor?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "characters_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "series"
            referencedColumns: ["id"]
          },
        ]
      }
      content_blog_post_comments: {
        Row: {
          author_id: string
          blog_post_id: string
          body: string
          created_at: string
          id: string
          updated_at: string
        }
        Insert: {
          author_id: string
          blog_post_id: string
          body: string
          created_at?: string
          id?: string
          updated_at?: string
        }
        Update: {
          author_id?: string
          blog_post_id?: string
          body?: string
          created_at?: string
          id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "content_blog_post_comments_blog_post_id_fkey"
            columns: ["blog_post_id"]
            isOneToOne: false
            referencedRelation: "content_blog_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      content_blog_posts: {
        Row: {
          author_id: string
          body: string
          created_at: string
          excerpt: string | null
          id: string
          is_published: boolean
          published_at: string | null
          slug: string
          title: string
          updated_at: string
        }
        Insert: {
          author_id: string
          body: string
          created_at?: string
          excerpt?: string | null
          id?: string
          is_published?: boolean
          published_at?: string | null
          slug: string
          title: string
          updated_at?: string
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          excerpt?: string | null
          id?: string
          is_published?: boolean
          published_at?: string | null
          slug?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      episodes: {
        Row: {
          created_at: string
          id: string
          order_index: number
          owner_id: string | null
          recap: string
          series_id: string
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          order_index?: number
          owner_id?: string | null
          recap?: string
          series_id: string
          title?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          order_index?: number
          owner_id?: string | null
          recap?: string
          series_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "episodes_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "series"
            referencedColumns: ["id"]
          },
        ]
      }
      locations: {
        Row: {
          created_at: string
          description: string
          id: string
          image_url: string | null
          kling_element_id: number | null
          kling_element_synced_at: string | null
          name: string
          owner_id: string | null
          series_id: string
          updated_at: string
          visual_descriptor: string | null
        }
        Insert: {
          created_at?: string
          description?: string
          id?: string
          image_url?: string | null
          kling_element_id?: number | null
          kling_element_synced_at?: string | null
          name: string
          owner_id?: string | null
          series_id: string
          updated_at?: string
          visual_descriptor?: string | null
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          image_url?: string | null
          kling_element_id?: number | null
          kling_element_synced_at?: string | null
          name?: string
          owner_id?: string | null
          series_id?: string
          updated_at?: string
          visual_descriptor?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "locations_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "series"
            referencedColumns: ["id"]
          },
        ]
      }
      private_items: {
        Row: {
          created_at: string
          description: string
          id: string
          name: string
          owner_id: string | null
        }
        Insert: {
          created_at?: string
          description: string
          id?: string
          name: string
          owner_id?: string | null
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          name?: string
          owner_id?: string | null
        }
        Relationships: []
      }
      prompt_assets: {
        Row: {
          category: string
          created_at: string
          description: string
          id: string
          image_url: string | null
          name: string
          owner_id: string | null
          updated_at: string
        }
        Insert: {
          category?: string
          created_at?: string
          description?: string
          id?: string
          image_url?: string | null
          name: string
          owner_id?: string | null
          updated_at?: string
        }
        Update: {
          category?: string
          created_at?: string
          description?: string
          id?: string
          image_url?: string | null
          name?: string
          owner_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      prompt_characters: {
        Row: {
          created_at: string
          description: string
          id: string
          image_asset_id: string | null
          name: string
          outfit: string
          owner_id: string | null
          traits: string
          updated_at: string
          voice: string
        }
        Insert: {
          created_at?: string
          description?: string
          id?: string
          image_asset_id?: string | null
          name: string
          outfit?: string
          owner_id?: string | null
          traits?: string
          updated_at?: string
          voice?: string
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          image_asset_id?: string | null
          name?: string
          outfit?: string
          owner_id?: string | null
          traits?: string
          updated_at?: string
          voice?: string
        }
        Relationships: [
          {
            foreignKeyName: "prompt_characters_image_asset_id_fkey"
            columns: ["image_asset_id"]
            isOneToOne: false
            referencedRelation: "prompt_assets"
            referencedColumns: ["id"]
          },
        ]
      }
      prompt_scenes: {
        Row: {
          content: Json
          created_at: string
          id: string
          owner_id: string | null
          title: string
          updated_at: string
        }
        Insert: {
          content?: Json
          created_at?: string
          id?: string
          owner_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          content?: Json
          created_at?: string
          id?: string
          owner_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      props: {
        Row: {
          created_at: string
          description: string
          id: string
          image_url: string | null
          name: string
          owner_id: string | null
          series_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string
          id?: string
          image_url?: string | null
          name: string
          owner_id?: string | null
          series_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          image_url?: string | null
          name?: string
          owner_id?: string | null
          series_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "props_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "series"
            referencedColumns: ["id"]
          },
        ]
      }
      scenes: {
        Row: {
          action: string
          action_plan: string
          audio_error: string | null
          audio_status: Database["public"]["Enums"]["scene_audio_status"]
          audio_url: string | null
          closing_beat_seconds: number
          created_at: string
          dialogue: string
          end_image_error: string | null
          end_image_hint: string
          end_image_status: Database["public"]["Enums"]["scene_image_status"]
          end_image_url: string | null
          end_image_variants: Json
          episode_id: string
          id: string
          image_error: string | null
          image_hint: string
          image_status: Database["public"]["Enums"]["scene_image_status"]
          image_url: string | null
          image_variants: Json
          location_id: string | null
          opening_beat_seconds: number
          order_index: number
          owner_id: string | null
          script: string
          series_id: string
          start_image_error: string | null
          start_image_hint: string
          start_image_status: Database["public"]["Enums"]["scene_image_status"]
          start_image_url: string | null
          start_image_variants: Json
          title: string
          updated_at: string
          video_duration_seconds: number | null
          video_end_seconds: number | null
          video_error: string | null
          video_job_id: string | null
          video_language: string
          video_provider: string | null
          video_start_seconds: number | null
          video_status: Database["public"]["Enums"]["shot_video_status"]
          video_url: string | null
          voice_id: string | null
        }
        Insert: {
          action?: string
          action_plan?: string
          audio_error?: string | null
          audio_status?: Database["public"]["Enums"]["scene_audio_status"]
          audio_url?: string | null
          closing_beat_seconds?: number
          created_at?: string
          dialogue?: string
          end_image_error?: string | null
          end_image_hint?: string
          end_image_status?: Database["public"]["Enums"]["scene_image_status"]
          end_image_url?: string | null
          end_image_variants?: Json
          episode_id: string
          id?: string
          image_error?: string | null
          image_hint?: string
          image_status?: Database["public"]["Enums"]["scene_image_status"]
          image_url?: string | null
          image_variants?: Json
          location_id?: string | null
          opening_beat_seconds?: number
          order_index?: number
          owner_id?: string | null
          script?: string
          series_id: string
          start_image_error?: string | null
          start_image_hint?: string
          start_image_status?: Database["public"]["Enums"]["scene_image_status"]
          start_image_url?: string | null
          start_image_variants?: Json
          title?: string
          updated_at?: string
          video_duration_seconds?: number | null
          video_end_seconds?: number | null
          video_error?: string | null
          video_job_id?: string | null
          video_language?: string
          video_provider?: string | null
          video_start_seconds?: number | null
          video_status?: Database["public"]["Enums"]["shot_video_status"]
          video_url?: string | null
          voice_id?: string | null
        }
        Update: {
          action?: string
          action_plan?: string
          audio_error?: string | null
          audio_status?: Database["public"]["Enums"]["scene_audio_status"]
          audio_url?: string | null
          closing_beat_seconds?: number
          created_at?: string
          dialogue?: string
          end_image_error?: string | null
          end_image_hint?: string
          end_image_status?: Database["public"]["Enums"]["scene_image_status"]
          end_image_url?: string | null
          end_image_variants?: Json
          episode_id?: string
          id?: string
          image_error?: string | null
          image_hint?: string
          image_status?: Database["public"]["Enums"]["scene_image_status"]
          image_url?: string | null
          image_variants?: Json
          location_id?: string | null
          opening_beat_seconds?: number
          order_index?: number
          owner_id?: string | null
          script?: string
          series_id?: string
          start_image_error?: string | null
          start_image_hint?: string
          start_image_status?: Database["public"]["Enums"]["scene_image_status"]
          start_image_url?: string | null
          start_image_variants?: Json
          title?: string
          updated_at?: string
          video_duration_seconds?: number | null
          video_end_seconds?: number | null
          video_error?: string | null
          video_job_id?: string | null
          video_language?: string
          video_provider?: string | null
          video_start_seconds?: number | null
          video_status?: Database["public"]["Enums"]["shot_video_status"]
          video_url?: string | null
          voice_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "scenes_episode_id_fkey"
            columns: ["episode_id"]
            isOneToOne: false
            referencedRelation: "episodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scenes_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scenes_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "series"
            referencedColumns: ["id"]
          },
        ]
      }
      scene_video_generations: {
        Row: {
          created_at: string
          duration_seconds: number | null
          id: string
          owner_id: string | null
          scene_id: string
          series_id: string
          video_job_id: string | null
          video_provider: string | null
          video_url: string
        }
        Insert: {
          created_at?: string
          duration_seconds?: number | null
          id?: string
          owner_id?: string | null
          scene_id: string
          series_id: string
          video_job_id?: string | null
          video_provider?: string | null
          video_url: string
        }
        Update: {
          created_at?: string
          duration_seconds?: number | null
          id?: string
          owner_id?: string | null
          scene_id?: string
          series_id?: string
          video_job_id?: string | null
          video_provider?: string | null
          video_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "scene_video_generations_scene_id_fkey"
            columns: ["scene_id"]
            isOneToOne: false
            referencedRelation: "scenes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scene_video_generations_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "series"
            referencedColumns: ["id"]
          },
        ]
      }
      series: {
        Row: {
          created_at: string
          description: string
          id: string
          owner_id: string | null
          story: string
          style: string
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string
          id?: string
          owner_id?: string | null
          story?: string
          style?: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          owner_id?: string | null
          story?: string
          style?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      shot_characters: {
        Row: {
          character_id: string
          owner_id: string | null
          shot_id: string
        }
        Insert: {
          character_id: string
          owner_id?: string | null
          shot_id: string
        }
        Update: {
          character_id?: string
          owner_id?: string | null
          shot_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shot_characters_character_id_fkey"
            columns: ["character_id"]
            isOneToOne: false
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shot_characters_shot_id_fkey"
            columns: ["shot_id"]
            isOneToOne: false
            referencedRelation: "shots"
            referencedColumns: ["id"]
          },
        ]
      }
      shot_props: {
        Row: {
          owner_id: string | null
          prop_id: string
          shot_id: string
        }
        Insert: {
          owner_id?: string | null
          prop_id: string
          shot_id: string
        }
        Update: {
          owner_id?: string | null
          prop_id?: string
          shot_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shot_props_prop_id_fkey"
            columns: ["prop_id"]
            isOneToOne: false
            referencedRelation: "props"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shot_props_shot_id_fkey"
            columns: ["shot_id"]
            isOneToOne: false
            referencedRelation: "shots"
            referencedColumns: ["id"]
          },
        ]
      }
      shot_variants: {
        Row: {
          created_at: string
          id: string
          image_url: string
          is_selected: boolean
          owner_id: string | null
          prompt: string
          shot_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          image_url: string
          is_selected?: boolean
          owner_id?: string | null
          prompt?: string
          shot_id: string
        }
        Update: {
          created_at?: string
          id?: string
          image_url?: string
          is_selected?: boolean
          owner_id?: string | null
          prompt?: string
          shot_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shot_variants_shot_id_fkey"
            columns: ["shot_id"]
            isOneToOne: false
            referencedRelation: "shots"
            referencedColumns: ["id"]
          },
        ]
      }
      shots: {
        Row: {
          action: string
          camera_note: string
          created_at: string
          dialogue: string
          id: string
          interaction: string
          order_index: number
          owner_id: string | null
          placement: string
          scene_id: string
          status: Database["public"]["Enums"]["shot_status"]
          updated_at: string
          variant_count: number
          video_error: string | null
          video_job_id: string | null
          video_provider: string | null
          video_status: Database["public"]["Enums"]["shot_video_status"]
          video_url: string | null
        }
        Insert: {
          action?: string
          camera_note?: string
          created_at?: string
          dialogue?: string
          id?: string
          interaction?: string
          order_index?: number
          owner_id?: string | null
          placement?: string
          scene_id: string
          status?: Database["public"]["Enums"]["shot_status"]
          updated_at?: string
          variant_count?: number
          video_error?: string | null
          video_job_id?: string | null
          video_provider?: string | null
          video_status?: Database["public"]["Enums"]["shot_video_status"]
          video_url?: string | null
        }
        Update: {
          action?: string
          camera_note?: string
          created_at?: string
          dialogue?: string
          id?: string
          interaction?: string
          order_index?: number
          owner_id?: string | null
          placement?: string
          scene_id?: string
          status?: Database["public"]["Enums"]["shot_status"]
          updated_at?: string
          variant_count?: number
          video_error?: string | null
          video_job_id?: string | null
          video_provider?: string | null
          video_status?: Database["public"]["Enums"]["shot_video_status"]
          video_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shots_scene_id_fkey"
            columns: ["scene_id"]
            isOneToOne: false
            referencedRelation: "scenes"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      scene_audio_status: "idle" | "generating" | "ready" | "error"
      scene_image_status: "idle" | "generating" | "ready" | "error"
      shot_status: "draft" | "generating" | "ready" | "error"
      shot_video_status: "idle" | "queued" | "processing" | "ready" | "error"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  storage: {
    Tables: {
      buckets: {
        Row: {
          allowed_mime_types: string[] | null
          avif_autodetection: boolean | null
          created_at: string | null
          file_size_limit: number | null
          id: string
          name: string
          owner: string | null
          owner_id: string | null
          public: boolean | null
          type: Database["storage"]["Enums"]["buckettype"]
          updated_at: string | null
        }
        Insert: {
          allowed_mime_types?: string[] | null
          avif_autodetection?: boolean | null
          created_at?: string | null
          file_size_limit?: number | null
          id: string
          name: string
          owner?: string | null
          owner_id?: string | null
          public?: boolean | null
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string | null
        }
        Update: {
          allowed_mime_types?: string[] | null
          avif_autodetection?: boolean | null
          created_at?: string | null
          file_size_limit?: number | null
          id?: string
          name?: string
          owner?: string | null
          owner_id?: string | null
          public?: boolean | null
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string | null
        }
        Relationships: []
      }
      buckets_analytics: {
        Row: {
          created_at: string
          deleted_at: string | null
          format: string
          id: string
          name: string
          type: Database["storage"]["Enums"]["buckettype"]
          updated_at: string
        }
        Insert: {
          created_at?: string
          deleted_at?: string | null
          format?: string
          id?: string
          name: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          format?: string
          id?: string
          name?: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Relationships: []
      }
      buckets_vectors: {
        Row: {
          created_at: string
          id: string
          type: Database["storage"]["Enums"]["buckettype"]
          updated_at: string
        }
        Insert: {
          created_at?: string
          id: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Relationships: []
      }
      iceberg_namespaces: {
        Row: {
          bucket_name: string
          catalog_id: string
          created_at: string
          id: string
          metadata: Json
          name: string
          updated_at: string
        }
        Insert: {
          bucket_name: string
          catalog_id: string
          created_at?: string
          id?: string
          metadata?: Json
          name: string
          updated_at?: string
        }
        Update: {
          bucket_name?: string
          catalog_id?: string
          created_at?: string
          id?: string
          metadata?: Json
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "iceberg_namespaces_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "buckets_analytics"
            referencedColumns: ["id"]
          },
        ]
      }
      iceberg_tables: {
        Row: {
          bucket_name: string
          catalog_id: string
          created_at: string
          id: string
          location: string
          name: string
          namespace_id: string
          remote_table_id: string | null
          shard_id: string | null
          shard_key: string | null
          updated_at: string
        }
        Insert: {
          bucket_name: string
          catalog_id: string
          created_at?: string
          id?: string
          location: string
          name: string
          namespace_id: string
          remote_table_id?: string | null
          shard_id?: string | null
          shard_key?: string | null
          updated_at?: string
        }
        Update: {
          bucket_name?: string
          catalog_id?: string
          created_at?: string
          id?: string
          location?: string
          name?: string
          namespace_id?: string
          remote_table_id?: string | null
          shard_id?: string | null
          shard_key?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "iceberg_tables_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "buckets_analytics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "iceberg_tables_namespace_id_fkey"
            columns: ["namespace_id"]
            isOneToOne: false
            referencedRelation: "iceberg_namespaces"
            referencedColumns: ["id"]
          },
        ]
      }
      migrations: {
        Row: {
          executed_at: string | null
          hash: string
          id: number
          name: string
        }
        Insert: {
          executed_at?: string | null
          hash: string
          id: number
          name: string
        }
        Update: {
          executed_at?: string | null
          hash?: string
          id?: number
          name?: string
        }
        Relationships: []
      }
      objects: {
        Row: {
          bucket_id: string | null
          created_at: string | null
          id: string
          last_accessed_at: string | null
          metadata: Json | null
          name: string | null
          owner: string | null
          owner_id: string | null
          path_tokens: string[] | null
          updated_at: string | null
          user_metadata: Json | null
          version: string | null
        }
        Insert: {
          bucket_id?: string | null
          created_at?: string | null
          id?: string
          last_accessed_at?: string | null
          metadata?: Json | null
          name?: string | null
          owner?: string | null
          owner_id?: string | null
          path_tokens?: string[] | null
          updated_at?: string | null
          user_metadata?: Json | null
          version?: string | null
        }
        Update: {
          bucket_id?: string | null
          created_at?: string | null
          id?: string
          last_accessed_at?: string | null
          metadata?: Json | null
          name?: string | null
          owner?: string | null
          owner_id?: string | null
          path_tokens?: string[] | null
          updated_at?: string | null
          user_metadata?: Json | null
          version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "objects_bucketId_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets"
            referencedColumns: ["id"]
          },
        ]
      }
      s3_multipart_uploads: {
        Row: {
          bucket_id: string
          created_at: string
          id: string
          in_progress_size: number
          key: string
          metadata: Json | null
          owner_id: string | null
          upload_signature: string
          user_metadata: Json | null
          version: string
        }
        Insert: {
          bucket_id: string
          created_at?: string
          id: string
          in_progress_size?: number
          key: string
          metadata?: Json | null
          owner_id?: string | null
          upload_signature: string
          user_metadata?: Json | null
          version: string
        }
        Update: {
          bucket_id?: string
          created_at?: string
          id?: string
          in_progress_size?: number
          key?: string
          metadata?: Json | null
          owner_id?: string | null
          upload_signature?: string
          user_metadata?: Json | null
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "s3_multipart_uploads_bucket_id_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets"
            referencedColumns: ["id"]
          },
        ]
      }
      s3_multipart_uploads_parts: {
        Row: {
          bucket_id: string
          created_at: string
          etag: string
          id: string
          key: string
          owner_id: string | null
          part_number: number
          size: number
          upload_id: string
          version: string
        }
        Insert: {
          bucket_id: string
          created_at?: string
          etag: string
          id?: string
          key: string
          owner_id?: string | null
          part_number: number
          size?: number
          upload_id: string
          version: string
        }
        Update: {
          bucket_id?: string
          created_at?: string
          etag?: string
          id?: string
          key?: string
          owner_id?: string | null
          part_number?: number
          size?: number
          upload_id?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "s3_multipart_uploads_parts_bucket_id_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "s3_multipart_uploads_parts_upload_id_fkey"
            columns: ["upload_id"]
            isOneToOne: false
            referencedRelation: "s3_multipart_uploads"
            referencedColumns: ["id"]
          },
        ]
      }
      vector_indexes: {
        Row: {
          bucket_id: string
          created_at: string
          data_type: string
          dimension: number
          distance_metric: string
          id: string
          metadata_configuration: Json | null
          name: string
          updated_at: string
        }
        Insert: {
          bucket_id: string
          created_at?: string
          data_type: string
          dimension: number
          distance_metric: string
          id?: string
          metadata_configuration?: Json | null
          name: string
          updated_at?: string
        }
        Update: {
          bucket_id?: string
          created_at?: string
          data_type?: string
          dimension?: number
          distance_metric?: string
          id?: string
          metadata_configuration?: Json | null
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "vector_indexes_bucket_id_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets_vectors"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      allow_any_operation: {
        Args: { expected_operations: string[] }
        Returns: boolean
      }
      allow_only_operation: {
        Args: { expected_operation: string }
        Returns: boolean
      }
      can_insert_object: {
        Args: { bucketid: string; metadata: Json; name: string; owner: string }
        Returns: undefined
      }
      extension: { Args: { name: string }; Returns: string }
      filename: { Args: { name: string }; Returns: string }
      foldername: { Args: { name: string }; Returns: string[] }
      get_common_prefix: {
        Args: { p_delimiter: string; p_key: string; p_prefix: string }
        Returns: string
      }
      get_size_by_bucket: {
        Args: never
        Returns: {
          bucket_id: string
          size: number
        }[]
      }
      list_multipart_uploads_with_delimiter: {
        Args: {
          bucket_id: string
          delimiter_param: string
          max_keys?: number
          next_key_token?: string
          next_upload_token?: string
          prefix_param: string
        }
        Returns: {
          created_at: string
          id: string
          key: string
        }[]
      }
      list_objects_with_delimiter: {
        Args: {
          _bucket_id: string
          delimiter_param: string
          max_keys?: number
          next_token?: string
          prefix_param: string
          sort_order?: string
          start_after?: string
        }
        Returns: {
          created_at: string
          id: string
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
        }[]
      }
      operation: { Args: never; Returns: string }
      search: {
        Args: {
          bucketname: string
          levels?: number
          limits?: number
          offsets?: number
          prefix: string
          search?: string
          sortcolumn?: string
          sortorder?: string
        }
        Returns: {
          created_at: string
          id: string
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
        }[]
      }
      search_by_timestamp: {
        Args: {
          p_bucket_id: string
          p_level: number
          p_limit: number
          p_prefix: string
          p_sort_column: string
          p_sort_column_after: string
          p_sort_order: string
          p_start_after: string
        }
        Returns: {
          created_at: string
          id: string
          key: string
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
        }[]
      }
      search_v2: {
        Args: {
          bucket_name: string
          levels?: number
          limits?: number
          prefix: string
          sort_column?: string
          sort_column_after?: string
          sort_order?: string
          start_after?: string
        }
        Returns: {
          created_at: string
          id: string
          key: string
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
        }[]
      }
    }
    Enums: {
      buckettype: "STANDARD" | "ANALYTICS" | "VECTOR"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      scene_audio_status: ["idle", "generating", "ready", "error"],
      scene_image_status: ["idle", "generating", "ready", "error"],
      shot_status: ["draft", "generating", "ready", "error"],
      shot_video_status: ["idle", "queued", "processing", "ready", "error"],
    },
  },
  storage: {
    Enums: {
      buckettype: ["STANDARD", "ANALYTICS", "VECTOR"],
    },
  },
} as const

